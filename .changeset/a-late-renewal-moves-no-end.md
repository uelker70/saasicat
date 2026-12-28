---
'@saasicat/nest': minor
---

A late renewal no longer moves the day a tenant leaves or changes plan

A period can be over while your renewal job has still to come.

- **A cancellation** declared in such a gap now takes effect at the end of the
  period that runs, instead of at once: with a month at 49 paid to 1 December, a
  cancellation on 10 December ends the subscription on 1 January and December is
  charged, where the tenant lost access that moment and paid nothing for it. The
  notice is measured against that period too, and an add-on cancelled on its own
  ends the same way (`SC-CANC-044`).
- **The last day of a period** still counts in full where no notice is owed. A
  month that ended at 14:00, cancelled at 15:00 before your nightly job came,
  ended at 15:00; it now ends at 14:00, the plan as well as an add-on, and the
  next month is not charged, as before. Where the tenant booked an add-on since
  14:00, the plan still ends at 15:00. From the next day on that month is the one
  that runs (`SC-CANC-045`, `SC-BUN-103`).
- **A downgrade**, a shorter rhythm or a version that takes something away now
  waits for the end of the period that runs, instead of being dated to the day
  that is over (`SC-CHG-045`). A move from 99 to 49 on 10 December takes effect
  on 1 January, and December costs 99.
- `computeNextPeriod` and `computeNextBundlePeriod` open the last period of a
  cancellation declared after the row's window was over as well, so that the
  account charges it when the renewal comes only after the end (`SC-PRIC-151`). So
  they do for a cancellation that lands on an end a few hours back. An end made at
  once is not caught up, as before.

For integrators:

- `SubscriptionBundlesService.cancelBundleFromSubscription` takes the
  subscription's row as `plan`, required, in place of `currentPeriodEnd`, and
  optionally `now`. `SubscriptionBundlePreviewService.previewCancel` requires
  the same `plan`, so that both name one day.
- `decideCancellation` takes an optional `endedUnrenewedAt`, and
  `resolveBundleCancelEffectiveAt` an optional `endedToday`: where the period
  before ended while no renewal has come. `decideCancellationFor` and the
  services fill them in.
- The type `PlanChangeContext` is gone; nothing took it.

The steps are in the upgrade guide, under "A late renewal no longer moves the
day a tenant leaves or changes plan".
