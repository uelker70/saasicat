---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
---

A scheduled change takes effect when it was scheduled for

A scheduled plan change takes effect at the moment it was scheduled for,
however late the run that makes it comes (`SC-CHG-028`): the window it opens
and the contract it ends in begin there, in the installation's zone. A change
scheduled for ten to midnight on 31 January in Berlin and made by a run at two
the next morning is billed on the 31st, and its next period begins at ten to
midnight on 28 February. Before, it was billed on the 1st, and the hours
between the old window and the run belonged to no period. Only where a
contract that began at or after that moment is in force when the run comes,
such as an add-on booked while the change was due, does the change take effect
when the run makes it.

A notice period is counted in calendar days in the installation's zone, and
the last day to cancel counts in full (`SC-CANC-035`). A term ending at 14:00
on 1 November in Berlin with thirty days of notice can be cancelled through
2 October, at any hour of it; counted in hours, as before, a cancellation from
15:00 that day was late. The day a tenant is shown as the deadline is the day
the decision applies. The reminder 14 days before a retirement takes effect
counts in the same days.

- Breaking for a `PendingPlanQueryPort` of your own: each
  `DuePendingPlanChange` carries `pendingEffectiveAt`, the moment the change
  was scheduled for. A change that arrives without it, or scheduled for a
  moment after the run, is not made and stays as it was.
- Breaking where you call `decideCancellation` yourself: `CancellationInput`
  requires `timeZone`, the installation's zone. `noticeDeadline` is now the
  first moment too late, the start of the day after the last day to cancel;
  `noticeDeadlineDays.until` names that last day.
- New in `@saasicat/core`: `lastDayToCancelFor` and `noticeClosesAt`.
  `retirementReminderDueAt` and `retirementReminderIsDue` take the zone.

The upgrade guide lists every change, in "A scheduled change takes effect when
it was scheduled for, and notice counts in days".
