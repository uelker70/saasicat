---
'@saasicat/spec': minor
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

A billing window is counted in the installation's calendar

A subscription's billing window is opened in the installation's zone
(`config/saas.yaml#timeZone`, UTC where the file names none). It is billed on
the day it opens there, and every period begins on that day, or on the last
day of a shorter month, at the time of day it opened, summer and winter
(`SC-SUB-051`). A subscription concluded at half past midnight on 31 January
in Berlin is billed on the 31st, 28 February and 31 March, each at half past
midnight in Berlin. Counted in UTC, as before, it was billed on the 30th, an
hour later on the clock in summer.

The row records the zone in the new column `subscriptions.billingTimeZone`,
beside the billing day, and the window is counted in that zone until a new one
is opened, whatever `timeZone` says by then (`SC-SUB-052`). A window that is
running now records no zone and goes on being counted in UTC, so its stored
period ends, and the charges and invoices that stand on them, stay as they
are. It takes the installation's zone when a window is next opened for it. The
three months before a retirement takes effect, the twelve months between two
retirements a subscriber is told of, and the months of an add-on's minimum
term are counted in the installation's zone as well (`SC-SUB-053`).

- Apply `1.0-a-billing-window-keeps-its-time-zone.postgres.sql`. Do not fill
  in `billingTimeZone` on the rows you have: a running window meets its stored
  period ends only in UTC.
- Breaking where an application opens a window or counts periods itself.
  `initialPeriodWindow`, `billingAnchorDay`, `columnsOfPeriodOpened` and
  `contractTaxPeriod` take the zone; the period functions take a calendar,
  which `billingCalendarOf(row)` reads off a subscription row;
  `resolvePlanAnchorDay` is `resolvePlanCalendar`; `calendarMonthsAfter` and
  `addMonths` are gone for `calendarMonthsAfterInZone` from `@saasicat/core`.
  Every input read from a subscription row requires `billingTimeZone`.
- Breaking for an implementation of your own: a `SubscriptionUsagePort`
  returns `billingTimeZone`, and a `TenantSubscriptionWritePort` is handed
  `timeZone` on `changePlanImmediate`, `applyOnboardingSelection` and
  `startAgain` and records it with the billing day wherever it opens a window.
  A persistence contract harness without a `subscriptionUsage` member declares
  that gap.
- Fixed: the minimum term of an add-on ran over the end of a shorter month. One
  month booked on 31 January ended on 3 March; it ends on 28 February. And the
  months of a retirement's lead and of the twelve months between two
  retirements were counted in UTC, so a notice arriving at half past midnight
  on 1 March in Berlin counted from 28 February.
- Fixed: a cancellation declared after its notice deadline, on a subscription
  with a change of rhythm scheduled, was held one period of the old rhythm
  past the term end: a year for a yearly plan moving to monthly. It lands at
  the end of the next period of the window the change opens.

The upgrade guide lists every changed signature, in "A billing window is
counted in the installation's calendar".
