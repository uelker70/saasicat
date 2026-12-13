---
'@saasicat/nest': patch
---

A change that opens a billing window is charged with what came before it

A plan change scheduled for a later date, such as a downgrade or a change to
yearly billing, reached the subscriber's account only the next time something
brought it up to date: without another change, the renewal a whole period
later, and its invoice with it. `materializeDuePlanChanges` now charges the
period the change opens as soon as it made the change (`SC-PRIC-113`).

What the subscription owes for the periods before the change is charged first,
by the same run and wherever else the platform opens a billing window: a plan
change made at once into a longer rhythm, an activation and a return
(`SC-PRIC-115`). A month the renewal job had opened and not charged yet was
lost when the window moved. A tenant on 49 a month who changed to 990 a year
in the middle of such a month was shown 964.71, the yearly price less the rest
of the month, and charged 990, and nobody the month.

Where that first charge cannot be written, the scheduled change stays due, and
the plan change, the activation and the return fail with nothing written; a
first activation, before which nothing is owed, does not ask for it. Where the
account lacked a contract the journal has to write for it, a plan change or an
activation is refused once with `409 SUBSCRIPTION_CHANGED`, and goes through
when made again.

There is nothing to do. An application that calls `recordDueCharges` around
these changes itself may go on doing so: a charge is written once.
