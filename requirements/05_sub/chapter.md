---
title: Subscriptions, terms and billing periods
---

This chapter is about time: when a term starts, how long it runs, which day of the month a tenant
is billed on, and what renews without anybody doing anything. Most of it is invisible while it
works. It is here because the one case where it did not work — a billing day quietly moving to the
28th and staying there — moved every other date with it.

### SC-SUB-001 — A tenant has one subscription

🟢

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/spec/tests/reference-sql-drift.test.js`
    - the reference schema makes one subscription per tenant impossible to break

<!-- END proof -->

### SC-SUB-002 — The minimum term is the billing period that was chosen, and it starts at activation

🟢 💰 Monthly or yearly. There is no third rhythm, and no commitment separate from the period unless
an operator configures one for an add-on.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - when the term and the period disagree
        - the later of the two decides
        - a subscription with no term at all falls back to the period

<!-- END proof -->

### SC-SUB-003 — A term renews by itself unless it was cancelled first

🟢 💰 The commitment renews with the period, because the commitment is the period.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/version-renewal.test.js`
    - computeNextPeriod
        - a declared cancellation does not stop the period from rolling
        - a landed cancellation does
        - a cancellation that landed while the window stands before it › rolls to the period its
          last moment lies in, whole, and once
        - a cancellation that landed while the window stands before it › on a boundary, to the
          period that ends there, and once
        - a cancellation that landed while the window stands before it › ${what}: ${moves ? 'rolls'
          : 'stays'}
        - the renewed period is also the renewed commitment
        - null when currentPeriodEnd null (Trial)
        - null when currentPeriodEnd is in the future
        - rolls MONTHLY period +1 month (daily cron, periodEnd 1 day before now)
        - rolls YEARLY period +1 year
        - cron lag: with several missed periods, jumps to the period that runs now

<!-- END proof -->

### SC-SUB-004 — A short month does not move the billing day

🟢 💰 A subscription billed on the 31st is billed on 28 February and then on 31 March. One billed on
the 30th is billed on the 30th of October, not the 31st: the day is "the 30th", not "the end of the
month". Reading the next date off the previous one let a single February move a tenant's billing day
permanently three days earlier, and every date derived from it moved too — the renewal, the notice
deadline, and the end date the customer was told about.

_Source:_ #220 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-billing-day-survives-a-short-month.test.js`
    - a subscription billed on the 31st
        - comes back to the 31st after February
        - and without an anchor it never comes back — the case this exists for
    - a subscription billed on the 30th
        - is billed on the 30th in a 31-day month
        - and on the 28th in February, then back to the 30th
    - a yearly subscription starting on a leap day
        - is billed on the 28th in ordinary years and the 29th when one comes round
    - a renewal that has already been through a February
        - rolls back onto the day the customer is billed on
        - and without a stored anchor keeps the day it landed on
    - a yearly subscription billed on the 31st
        - stays on the 31st, because the month is the same one every year
- `packages/nest/tests/a-billing-window-counts-in-its-own-calendar.test.js`
    - a retirement told to a subscription counted in Berlin
        - a window that opened on the last day of February, on a row without a day, keeps the 31st
          it ends on
- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - a period boundary on a month end stays on a month end
        - 31 January plus a month is the end of February
        - and in a leap year, the 29th
        - 31 March plus a month is 30 April
        - 29 February plus a year is 28 February
        - a day that exists in both months is untouched
        - December rolls into the next year
- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - the boundaries of the periods a late renewal charges
        - on the 31st, they fall on the 31st or on the last day of a shorter month
        - in Berlin, they keep their hour there over the change of the clocks
        - a row of ${rhythm} plan that records no billing day, run on ${runs}: as many periods, each
          once and whole

<!-- END proof -->

### SC-SUB-005 — The billing day is fixed when a period opens and is never rewritten by a renewal

🟢 💰 Reading its own previous result is precisely the drift it exists to stop.

_Source:_ #220

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-billing-day-survives-a-short-month.test.js`
    - iterating to the next boundary
        - keeps the anchor across every step it takes
        - and reaches the anchor day itself where the month is long enough
        - and an explicit anchor overrides the start it was given
    - a renewal that has already been through a February
        - rolls back onto the day the customer is billed on
        - and without a stored anchor keeps the day it landed on
    - a subscription billed on an ordinary day
        - is billed on that day in every month, long or short
        - and the first of the month is not confused with the last of the one before
    - a window opened by a change
        - makes the day it opens on the day the customer is billed on
    - an anchor that cannot be a day of a month
        - ${impossible} is treated as absent, not as a day
        - while a possible one is used
    - an impossible anchor handed to the iteration
        - is treated as absent for the whole walk, not for each step
- `packages/nest/tests/version-renewal.test.js`
    - computeNextPeriod
        - a declared cancellation does not stop the period from rolling
        - a landed cancellation does
        - a cancellation that landed while the window stands before it › rolls to the period its
          last moment lies in, whole, and once
        - a cancellation that landed while the window stands before it › on a boundary, to the
          period that ends there, and once
        - a cancellation that landed while the window stands before it › ${what}: ${moves ? 'rolls'
          : 'stays'}
        - the renewed period is also the renewed commitment
        - null when currentPeriodEnd null (Trial)
        - null when currentPeriodEnd is in the future
        - rolls MONTHLY period +1 month (daily cron, periodEnd 1 day before now)
        - rolls YEARLY period +1 year
        - cron lag: with several missed periods, jumps to the period that runs now

<!-- END proof -->

### SC-SUB-006 — Billing dates do not move when the clock does

🟢 Period boundaries are computed so that a daylight-saving change cannot shift a billing date by a
day.

_Source:_ release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/billing-period.test.js`
    - initialPeriodWindow MONTHLY — exactly 1 month
    - initialPeriodWindow YEARLY — exactly 1 year
    - initialPeriodWindow in UTC — the day the clocks change in Europe moves no boundary
    - initialPeriodWindow in Berlin — a change of clocks inside the period moves no boundary off its
      day
    - periodEndAfter MONTHLY — next period after now
    - periodEndAfter YEARLY — skips multiple years
    - periodEndAfter with null startedAt — iterate from now
    - periodEndWithMinLead YEARLY with ≥42d lead — directly currentPeriodEnd
    - periodEndWithMinLead MONTHLY with &lt;42d lead — skips period
    - periodEndWithMinLead — minLeadDays configurable (14d, accepts exactly 14d)
    - periodEndWithMinLead — minLeadDays 15d on same date jumps to next period

<!-- END proof -->

### SC-SUB-051 — A billing window is opened and billed in the installation's time zone

🟢 💰 A billing window is opened in the installation's time zone: the day a subscription is billed on
is the day its window opens there, and every period of that window begins on that day — or on the
last day of a shorter month — at the time of day the window opened there, summer and winter. The
window of a scheduled change opens on the date of the change, however late it is made
(`SC-CHG-040`). A subscription concluded at half past midnight on 31 January in Berlin is billed on
the 31st, then on 28 February and on 31 March, each at half past midnight in Berlin; counted in UTC
it would be billed on the 30th, and an hour off the clock once the clocks change. Where the clocks
skip that time of day on the billing day, the period begins at the moment they jump to, and later
periods keep that time: the time of day is read from the boundary before, not stored.

_Source:_ #543

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-month-later-is-the-same-time-of-day-in-the-zone.test.js`
    - a step of months lands on its day, or on the last day of a shorter month
        - ${months} months from ${from} on day ${day} in Berlin is ${to}
        - ${months} months from ${from} on day ${day} in Berlin is ${to}
        - a leap day a year on is the last day of February, and comes back in the next leap year
        - a step crosses the turn of the year in either direction
    - a step of months keeps the time of day a clock in the zone shows
        - ten in the morning stays ten across the change to summer time, an hour less apart
        - ten in the morning stays ten across the change to winter time, an hour more apart
        - half past midnight on the 31st is billed on the 31st, or the last day, at half past
          midnight
        - half past two on the day the clocks skip it is three, and a step from there stays at three
        - half past two on the day the clocks show it twice is the first of the two
        - a zone half an hour off the hour reads its own day
        - a zone in the south keeps its time as its summer ends in April and begins in October
        - a zone fourteen hours ahead of UTC reads its own day
- `packages/core/tests/a-window-records-its-calendar-when-it-opens.test.js`
    - a window opened
        - in Berlin at half past midnight is billed on the day it is there, and records Berlin
        - in UTC at the same moment is billed on the day it is in UTC
        - after the first of its periods is billed on the day they count from
        - without a zone is refused rather than counted in UTC
- `packages/nest/tests/a-billing-window-counts-in-its-own-calendar.test.js`
    - a window counted in Berlin
        - is billed on the 31st, or the last day of a shorter month, at half past midnight there
        - keeps the time of day across the change to summer time, forwards and backwards
        - keeps the time of day across the change back to winter time, forwards and backwards
        - steps backwards as the mirror of forwards, also after a clamped month
        - yearly from a leap day, on the 28th in ordinary years and the 29th when one comes round
        - a step into the hour the clocks skip lands at three, and the window runs on at three
        - a step onto the hour the clocks repeat takes its first occurrence
        - without an anchor, reads the day the boundary shows in Berlin, not in UTC
        - finds the next boundary after a moment, and the first one a lead of days away
        - the end of a term with no period end recorded is counted in the row’s zone
        - a renewal rolls the window on to the next boundary in Berlin
    - a cancellation that misses the notice window of a window counted in Berlin
        - lands one period past the term end, on the anchor, at half past midnight there
        - without a stored anchor, keeps the day its term end shows in Berlin over every step
        - with a stored anchor that cannot be a day, keeps the day its term end shows over every
          step
    - a retirement told to a subscription counted in Berlin
        - takes effect at a term end on the anchor, at half past midnight there
        - without a stored anchor, on the day the window opened in Berlin
- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - the boundaries of the periods a late renewal charges
        - in Berlin, they keep their hour there over the change of the clocks
- `packages/nest/tests/a-late-run-writes-what-a-daily-run-wrote.test.js`
    - a boundary the clocks move by half an hour
        - costs an add-on without a window no month beside a plan renewed a year late
- `packages/nest/tests/a-window-opens-in-the-installations-zone.test.js`
    - a window opened in an installation in Berlin
        - by a change today is billed on the 31st there, and records Berlin
        - by an activation the store makes whole
        - by an activation, which books its add-ons in the calendar of that window
        - by an activation made step by step
        - by a scheduled change coming due
        - by a tenant coming back before its deletion day
    - a window opened in an installation that names no zone
        - is counted in UTC, and records it
        - and so is one a scheduled change opens
    - a window opened at half past midnight in Berlin, from end to end
        - is rolled on and charged along the boundaries it stored
- `packages/nest/tests/a-window-yet-to-open-is-counted-in-the-installations-zone.test.js`
    - a retirement in Berlin counted past the window running now
        - after a change of rhythm scheduled on a row with no zone, in Berlin from the day it lands
        - after the same change on a row that records another zone
        - after a trial, from the day the first paid window opens in Berlin
        - for an add-on billed with the plan, at the plan’s term end in Berlin
        - for an add-on billed with the plan, after a change to another plan in the same rhythm
        - for an add-on in its own rhythm, at its period end in Berlin once the plan’s new window
          runs
    - a cancellation in Berlin declared after its notice window closed
        - after a change of rhythm scheduled for its term end, at a month end in Berlin
        - and the account says so, in an installation in Berlin
        - with no change scheduled, a year on in the row’s own calendar
        - in a trial, at its end, whatever the notice
- `packages/nest/tests/an-account-is-charged-in-its-windows-calendar.test.js`
    - a window counted in Berlin, caught up over both changes of the clocks
        - is charged every period once, none missing, and its discount for its first cycles
        - and a discount for three months in the months that start before three months are up
- `packages/nest/tests/an-add-on-meets-the-boundary-its-plan-has.test.js`
    - an add-on booked inside a plan period whose end the clocks moved to three
        - a quarter to three on 28 February runs to the end of the plan’s period
        - booked the moment the plan’s period began, it runs the whole period
        - booked a minute after it began, it runs to the same end
        - is quoted the whole period, at the whole price
        - is booked with the window the preview quoted
        - a booking made before the plan had a period joins it for the whole period
        - a whole cycle measured back from that end holds as many days as the real one
    - a monthly add-on on a yearly plan whose end the clocks moved to three
        - booked in its last month, runs to the end of the plan’s period
        - booked in summer, ends on the plan’s day at the time the plan’s period began
        - a yearly add-on runs to the end of the plan’s period

<!-- END proof -->

### SC-SUB-052 — A billing window keeps the calendar it was opened in

🟢 💰 The time zone a window is opened in is recorded beside its billing day, and its periods are
counted in that zone until a new window is opened, whatever the installation's `timeZone` says by
then. The period ends a subscription has stored are what its charges and invoices stand on: counted
on in another calendar they are no longer met after the next change of clocks, a discount counted
in periods loses its place, and a boundary in the night hour at a month's end skips a month. A
window that records no zone is counted in UTC.

_Source:_ #543

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-window-records-its-calendar-when-it-opens.test.js`
    - a write that opens no window
        - records nothing, and the period, the day and the zone stay as they are
- `packages/nest/tests/a-billing-window-counts-in-its-own-calendar.test.js`
    - the calendar a row names
        - is UTC where the row records no zone
    - a window whose row records no zone
        - is counted to the millisecond as on UTC fields, on every anchor, in both rhythms
        - meets the UTC-stable boundaries it stored over both changes of the clocks
    - a retirement told to a subscription counted in Berlin
        - and one whose row records no zone keeps its UTC-stable term ends
- `packages/nest/tests/a-window-opens-in-the-installations-zone.test.js`
    - an installation that changes its zone
        - opens the next window in the zone it names now
        - counts a window opened in Berlin on in Berlin
- `packages/nest/tests/a-window-yet-to-open-is-counted-in-the-installations-zone.test.js`
    - a retirement in Berlin counted inside the window running now
        - with no change scheduled, on the row’s own calendar
        - with a change scheduled after the date, on the row’s own calendar up to it
        - for an add-on in its own rhythm with no change scheduled, on the row’s calendar
        - a row counted in Berlin in an installation in UTC stays in Berlin
    - a cancellation in Berlin declared after its notice window closed
        - with no change scheduled, a year on in the row’s own calendar
- `packages/nest/tests/an-account-is-charged-in-its-windows-calendar.test.js`
    - a window whose row records no zone, caught up over the same changes
        - meets its UTC-stable boundaries: every period once, its discount for its first cycles
        - and a discount for three months in its first three

<!-- END proof -->

### SC-SUB-053 — Calendar months are counted in the installation's time zone

🟢 The three calendar months before a retirement takes effect, the twelve months that lie between
two retirements a customer is told of, and the months of an add-on's minimum term are months of the
installation's calendar: the same day of the month there, or the last day of a shorter month, at
the same time of day. The three months counted from a notice that arrives at half past midnight on
1 March in Berlin end on 1 June, not on 28 May, and a minimum term of one month booked on
31 January ends on 28 February.

_Source:_ #543

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-month-later-is-the-same-time-of-day-in-the-zone.test.js`
    - calendar months on the day of the month the zone shows
        - half past midnight on 1 March in Berlin is three months on 1 June, not 28 May
        - end on the last day of a month that has no such day
        - keep the time of day across both changes of daylight saving time
        - twelve months back land on the same day, or the last day of February
        - twelve months back keep the time of day in a year whose clocks changed a day later
        - in UTC are the moments the arithmetic on UTC fields gives, to the millisecond
        - are refused without a zone, and for part of a month
- `packages/nest/tests/a-retirement-takes-effect-at-a-term-end.test.js`
    - the lead before a retirement takes effect
        - counts three months from the day the notice arrived in the installation’s zone
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - a subscription is reached at most once in twelve months
        - counted in the installation’s zone
        - a waiting notice counts them in the installation’s zone too
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the date an add-on retirement reaches a booking on
        - counts its three months in the installation’s zone
    - twelve months between two retirements of one subscription
        - are counted in the installation’s zone
        - a waiting notice counts them in the installation’s zone too
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - SubscriptionBundlePreviewService — previewAdd
        - the preview quotes a commitment ending on its day in the installation’s zone
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — addBundleToSubscription
        - a commitment ends on its day of the month in the installation’s zone

<!-- END proof -->

### SC-SUB-007 — A subscription with no period does not renew

🟢 A trial, or a subscription still waiting on a negotiated contract, has nothing to roll forward.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/version-renewal.test.js`
    - computeNextPeriod
        - null when currentPeriodEnd null (Trial)

<!-- END proof -->

### SC-SUB-008 — A declared cancellation does not stop the renewal until it lands

🟢 💰 Where a notice period pushed the ending into the following period, that period has to exist
before it can end.

_Source:_ release 1.0.0-rc.6

### SC-SUB-009 — A tenant in arrears can still cancel

🟢 💰 A tenant whose payment failed wanting out is the single most important cancellation there is,
and a status check placed one line too early would refuse it.

_Source:_ #218

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/every-way-a-tenant-meets-the-end.test.js`
    - a tenant whose payment failed
        - can still cancel, and lands at the same date as anybody else

<!-- END proof -->

### SC-SUB-010 — A subscription that has ended can no longer change plan

🟢 Nor complete onboarding or book an add-on.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/every-way-a-tenant-meets-the-end.test.js`
    - activating a subscription that has already ended
        - is refused on the atomic path, which is the preferred one
        - while a running subscription is activated as before
        - and the write carries what the route read, so a late cancellation wins

<!-- END proof -->

### SC-SUB-011 — A subscription with nothing left to run is recorded as ended

🟢 Rather than left looking active for good, because nothing downstream would ever have moved it.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/every-way-a-tenant-meets-the-end.test.js`
    - activating a subscription that has already ended
        - is refused on the atomic path, which is the preferred one
        - while a running subscription is activated as before
        - and the write carries what the route read, so a late cancellation wins

<!-- END proof -->

### SC-SUB-012 — A new version of a plan does not move a customer who already bought one

🔵 _(Superseded on 2026-10-01 by `SC-SUB-024`.)_ It is offered as a pending change instead. A change
that only improves things takes effect at the next renewal; one that takes something away only takes
effect if the tenant accepted it, and is otherwise dropped when its date arrives.

_Source:_ release 1.0.0-rc.6 · `docs/explanation/data-model.md`

### SC-SUB-013 — Nothing rolls forward onto a subscription whose cancellation has landed

🔴 _(Withdrawn on 2026-10-01.)_ A version becomes due because a date arrived, not because anybody
still wants it.

_Source:_ release 1.0.0-rc.6

### SC-SUB-014 — Accepting the same pending version twice changes nothing

🔴 _(Withdrawn on 2026-10-01.)_ And accepting one when none is pending is refused rather than silently
accepted.

_Source:_ `docs/reference/error-codes.md`

### SC-SUB-015 — A scheduled change that comes due after the customer has left is declined and recorded

🟢 A change that never happened is something an operator may be asked about later.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-is-a-boundary.test.js`
    - a change scheduled before the customer cancelled
        - is declined once the cancellation has taken effect
        - but a cancellation still to come declines nothing
        - and an uncancelled subscription is applied as before
- `packages/nest/tests/pending-plan-materialization.test.js`
    - materializes all due pending plan changes and invalidates each tenant
    - defaults to MONTHLY cycle when pendingBillingCycle is null
    - is non-fatal per tenant — one failure does not abort the run
    - no-op when nothing is due
    - a scheduled change keeps the version the subscriber is bound to where it leaves the plan as it
      is
    - a scheduled change to another plan binds the version it was quoted at
    - a scheduled switch to a newer version of the same plan binds that version
    - the run reads and writes every tenant's change inside the bypass
    - the contract a scheduled change ends in records what was agreed when it was scheduled, read
      before the write clears it

<!-- END proof -->

### SC-SUB-016 — A subscription always has its subscriber, whichever path created the tenant

🟢 💰 Self-registration creates both together (`SC-REG-022`), and
a tenant an operator creates through the administration, a command or the integrator's own form
(`SC-SCOPE-006`) gets its subscriber in the same step, so no contract is ever frozen and no
charge ever arises without a party to it.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-is-concluded-with-its-subscriber.test.js`
    - no contract arises without its subscriber
        - a contract for a tenant without one is refused, and nothing is written
        - replacing the contract in force is refused before that contract is closed
        - a frozen contract is refused before the one in force is closed
    - a change that ends in a contract asks for the subscriber before it is written
        - a plan change is refused, and no plan is written
        - booking an add-on is refused, and nothing is booked
        - reactivating one is refused as well, being a purchase again
        - while cancelling one is not refused: a cancellation is a declaration
    - a completed sign-up names its subscriber from what it collected
        - the registered name as the legal name, the verified address for invoices, and the billing
          details of step 4
- `packages/nest/tests/an-offer-is-concluded-with-its-contract.test.js`
    - the party an offer is concluded with
        - a subscriber passed in is created on the transaction, before the contract that names it
        - a failure after it undoes the subscriber with the contract, and the next attempt creates
          one
        - a tenant with no subscriber and none passed in is refused before anything is written
        - a subscriber passed in for a tenant that has one is refused before anything is written
        - a subscriber without a legal name is refused before anything is written
        - a retry after the conclusion answers with it and creates no second subscriber
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a tenant without a subscriber is refused before the contract in force is closed
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - every contract names the subscriber it is concluded with
        - every tenant with a subscription or a contract gets one subscriber, named from its own
          table, in the order it came

<!-- END proof -->

### SC-SUB-017 — A subscriber's legal identity can be corrected, not replaced, under a running contract

🟡 _(Decided, not yet delivered.)_ 💰 Contact details, such as the address or the invoice email,
can be changed at any time, and later invoices carry the new ones. The legal name and the tax
identifiers are the party the contract was concluded with (`SC-AUD-020`). While a contract runs
they change only as a correction of that same party, such as a misspelt name, a wrong tax
identifier or a change of name the same legal entity went through, which the operator records
with the values it replaces and the reason (`SC-ADM-020`); later invoices carry the corrected
identity, and the contract keeps its copy as concluded. SaaSiCat cannot tell a correction from
another legal entity taking over, so the operator declares which it is: a takeover is a transfer
or a new contract rather than an edit, the same rule `SC-PRIC-092` applies to the issuer.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-is-concluded-with-its-subscriber.test.js`
    - a contract names the parties it is concluded with
        - a later correction of the subscriber leaves the copy on the contract
- `packages/nest/tests/a-subscriber-identity-is-corrected-not-replaced.test.js`
    - contact details
        - change at any time: what is named is written, null clears, the rest is kept
        - do not include ${field}, which is refused rather than dropped
    - a correction of the legal identity
        - writes the corrected values and records the ones it replaced, why, and by whom
        - declared as another legal entity taking over is refused, and nothing changes
        - ${what} is refused, and nothing is recorded
        - of a subscriber that does not exist is refused as not found
- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - the tenant changes how it is reached
        - the ${field} reaches the service through the pipe and is refused there, not dropped

<!-- END proof -->

### SC-SUB-018 — A tenant can change the address and email it is billed at, but not clear them

🔵 _(Superseded on 2026-11-22 by `SC-SUB-047`.)_ 💰 A user holding the billing permission
(`SC-UI-023`) changes the subscriber's address and invoice email in the tenant's billing area; later
invoices carry the new ones (`SC-SUB-017`). The street, postal code, city, country and invoice email
are what sign-up asked for and what an invoice cannot be sent without (`SC-PRIC-032`), so a change
can replace them and is refused where it would leave one empty. The legal name and the tax
identifiers are refused there by name, not dropped: the operator corrects them.

_Source:_ #303

### SC-SUB-047 — A tenant changes the contact details left to it, and never clears them

🟢 💰 A user holding the billing permission (`SC-UI-023`) changes the subscriber's contact details
in the tenant's billing area, and later invoices carry the new ones (`SC-SUB-017`). An application
that keeps some of them in a page of its own names the ones the tenant changes there; where it names
none, the tenant changes every one. A change of any other is refused by name with
`SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE` and nothing of it is written, and the billing area shows those
details as text, with the application's sentence saying where they are changed; what holds the next
contract back is still named, those details included (`SC-PRIC-070`). What the application writes
from its own page is not limited by this. The street, postal code, city, country and invoice email
are what sign-up asked for and what an invoice cannot be sent without (`SC-PRIC-032`), so a change
can replace them and is refused where it would leave one empty. The legal name and the tax
identifiers are refused there by name, not dropped: the operator corrects them.

_Source:_ #303 · #524

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - the tenant changes how it is reached
        - the ${field} can be changed but not cleared, and a refused change writes nothing
        - the ${field} reaches the service through the pipe and is refused there, not dropped
    - the tenant sees what holds its next contract back
        - an empty field of the address is named though the application keeps the address elsewhere
    - an application decides which details its tenant changes in the billing area
        - the tenant is told which details it changes here: every one where the application names
          none
        - the details it names are answered once each, in the order every screen names them
        - a detail it names is changed, and the others are kept
        - a detail kept elsewhere, ${label}, is refused by name and nothing of the change is written
        - a detail kept elsewhere is refused by its name, not its value: ${label}
        - a refused country records no change of the tax origin
        - a legal name sent beside a detail kept elsewhere is refused as the legal identity
        - the invoice email it may change is still not cleared
        - where it names none, the tenant changes none
        - the application's own page changes what the billing area refuses
    - the billing details through the application's ValidationPipe
        - the ${field} kept elsewhere is refused by its name, though its value is ${why}
        - the ${field} the tenant changes is refused by its name for ${why}
        - a detail the tenant changes is written through the pipe
        - a field no change has is still refused by the pipe, and nothing is written
        - the legal identity is refused first, before a detail kept elsewhere
    - the details an application names are held to at the start
        - ${named} stops the start, saying why
        - a single name instead of a list stops the start
        - named under tenantBilling, it reaches the routes that serve the billing details
    - the billing details where no payment gateway is wired
        - are mounted once, with a gateway and without one
        - the tenant reads them and changes what the application lets it change
        - a name that is not a contact detail stops the start there too
- `packages/ui-vue/tests/billing-details-are-shown-to-whoever-may-see-them.test.js`
    - loading the billing details
        - an answer ${label} is an error, not a card that offers every field
- `packages/ui-vue-tenant/tests/component/a-tenant-finds-its-billing-under-billing.test.ts`
    - the details the application keeps elsewhere
        - are shown as text, followed by the sentence saying where they are changed, and only the
          rest is a field
        - a save sends only what the tenant changes here
        - the application's own sentence replaces the default one
        - the application's slot replaces the sentence, so it can link to its page
        - where the tenant changes none of them, every one is text and nothing offers to save
        - where the tenant changes every one, nothing is kept elsewhere and no sentence says so
        - an empty one is still named in what holds the next contract back, and shown as not stated
        - a change the server says is made elsewhere is refused in the reader's language
          (${locale}), by the field's label
        - an answer that does not say which details the tenant changes here is a failure to load

<!-- END proof -->

### SC-SUB-048 — A new subscriber is assessed only with a full address where a tax adapter decides

🟢 💰 Before an application creates a subscriber, `SubscriberService.assessNewSubscriber` asks the
tax adapter whether it treats it. Where `config/saas.yaml` names an adapter, details without the
street, postal code, city and country are refused first with `SUBSCRIBER_IDENTITY_INCOMPLETE`,
naming the empty fields, and the adapter is not asked: a subscriber created without them could be
given no contract (`SC-PRIC-069`). Without an adapter nothing changes.

_Source:_ #528

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-new-subscriber-is-assessed-before-it-is-created.test.js`
    - where a tax adapter decides, a new subscriber is assessed only with a complete address
        - without the city: refused naming it, and neither the adapter nor the number service asked
        - a city of blanks is no city
        - no address at all: all four named, in the order an invoice names them
        - all four without a second line: assessed as before, the number checked
        - without an adapter, details without an address are assessed as before

<!-- END proof -->

### SC-SUB-049 — A line of the address holds one bound, wherever it arrives

🟢 💰 Each line of a subscriber's address — street, second line, postal code, city — holds at most
the number of characters `SUBSCRIBER_ADDRESS_MAX_LENGTHS` from `@saasicat/core` names for it, once
trimmed, wherever it arrives: sign-up, a subscriber an application creates, a change of the contact
details, and the operator's correction of the subscriber an invoice names (`SC-PRIC-143`), which
holds the legal name and the tax identifiers to a bound of their own. The platform refuses a longer
line itself with `SUBSCRIBER_DETAIL_INVALID`, naming the field, so the bound holds whether or not
the application installs a `ValidationPipe`, and a route that declares a bound to that pipe declares
the same one. A detail the billing area keeps elsewhere is refused by its name before its length is
judged (`SC-SUB-047`). The same value is then answered the same way through every door and under
every consumer's wiring, rather than accepted through one and refused through the next.

_Source:_ #524

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-line-of-the-address-holds-one-bound.test.js`
    - a line of the address holds one bound
        - the bounds are the ones promised
        - the operator's correction holds a line of the address to its bound, and the rest to its
          own
        - a subscriber is created with the ${field} at its bound, the blanks around it not counted
        - a subscriber with the ${field} a character over it is refused, naming it
        - a form bound by `subscriberContactMaxLengthOf` stops each contact detail exactly where the
          platform refuses
        - a change of the contact details is held to it with no pipe at all, and nothing is written
        - ${why} leaves the bound to the platform: the application's pipe passes a longer line
- `packages/nest/tests/a-sign-up-activates-on-a-confirmed-payment-method.test.js`
    - step 4 behind the application's pipe measures a line of the address once
        - takes a ${field} ${why}, trimmed
        - refuses a ${field} ${why} with the platform's own answer, naming it
- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - the billing details through the application's ValidationPipe
        - the ${field} kept elsewhere is refused by its name, though its value is ${why}
        - the ${field} the tenant changes is refused by its name for ${why}
        - a detail the tenant changes is written through the pipe
        - a field no change has is still refused by the pipe, and nothing is written
        - the legal identity is refused first, before a detail kept elsewhere
- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - a cancellation settles what it is given before anything else
        - takes a line of the address at its own bound, though the legal name may be longer
        - refuses a line of the address a character over its own bound, as the command line gives it
    - a correction behind the application's pipe is measured once
        - takes a ${field} ${why}, trimmed
        - refuses a ${field} ${why} with the platform's own answer, naming it

<!-- END proof -->

### SC-SUB-050 — Legal name, tax identifiers and country hold one bound and one form at every way in

🟢 💰 A subscriber's legal name holds at most `SUBSCRIBER_LEGAL_NAME_MAX_LENGTH` characters and each
tax identifier — the VAT identification number and the tax number — at most
`SUBSCRIBER_TAX_IDENTIFIER_MAX_LENGTH`, both from `@saasicat/core`, once trimmed and counted as a
line of the address is counted (`SC-SUB-049`); a VAT number is measured as it was written, before
its spaces, dots and hyphens are dropped. The country is upper-cased and held to its two letters.
Each holds wherever it arrives — sign-up, a subscriber an application creates, a correction of the
legal identity (`SC-SUB-017`), and the operator's correction of the subscriber an invoice names
(`SC-PRIC-143`) — whether or not the application installs a `ValidationPipe`. The platform refuses a
value out of its bound or its form itself with `SUBSCRIBER_DETAIL_INVALID`, naming the field, and no
route declares a bound or a form of its own for that pipe, so sign-up takes `de` as `DE` as every
other way in does. A sign-up's tenant name, which becomes the legal name at step 4, holds between
`REGISTRATION_TENANT_NAME_MIN_LENGTH` and `REGISTRATION_TENANT_NAME_MAX_LENGTH` characters once
trimmed, judged where the sign-up starts and refused there with the same code naming `tenantName`.
An input bound by `subscriberIdentityMaxLengthOf` stops the person exactly where the platform would
refuse.

_Source:_ #524 (decided 2026-11-23)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-contact-input-is-bound-where-the-platform-refuses.test.js`
    - the input of a detail of the legal identity
        - holds the legal name to 300 and each tax identifier to 30
        - the operator's correction of an invoice holds each detail to the bound it has wherever it
          arrives
- `packages/nest/tests/a-sign-up-activates-on-a-confirmed-payment-method.test.js`
    - step 4 behind the application's pipe judges the tax identifiers and the country as elsewhere
        - takes a ${field} at its bound, trimmed
        - refuses a ${field} a character over it with the platform's own answer, naming it
        - takes a country in lower case as its code
        - refuses a country that is no code with the platform's own answer, naming it
- `packages/nest/tests/an-identity-detail-holds-one-bound.test.js`
    - each detail of the legal identity holds one bound
        - the bounds are the ones promised
        - a subscriber is created with the ${field} at its bound, the blanks around it not counted
        - a subscriber with the ${field} a character over it is refused, naming it
        - a correction of the legal identity takes the ${field} at its bound and refuses one over
          it, writing nothing
        - a VAT number is measured as it was written, before its separators are dropped
        - a country is taken in its form wherever it arrives, upper-cased first
        - ${why}, leaves the judgement to the platform: the application's pipe passes it
- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - a cancellation settles what it is given before anything else
        - takes a tax identifier at its own bound and refuses one a character over it, as the
          command line gives it
    - a correction of a tax identifier behind the application's pipe holds the bound it has everywhere
        - takes the ${field} at its bound, trimmed
        - refuses the ${field} a character over it with the platform's own answer, naming it
        - takes a country in lower case, as every way in does
- `packages/nest/tests/registration-service.test.js`
    - start() takes a tenant name at either end of its bounds, counted once trimmed
    - start() refuses a tenant name of ${what} with no pipe at all, keeping and sending nothing
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - an invoice cancelled from the subscriber’s record
        - stops each correction where the platform would refuse that detail on any way in
- `packages/ui-vue/tests/component/an-operator-corrects-the-subscriber.test.ts`
    - the operator corrects the subscriber in its record
        - each field of the identity stops where the platform would refuse it
- `packages/ui-vue/tests/component/pilot-dialogs.test.ts`
    - the pilot subscriber's address
        - the name and the VAT number stop where the platform would refuse them as the legal name
          and a tax identifier

<!-- END proof -->

### SC-SUB-019 — A subscriber is shown the price of the version they are bound to

🟢 💰 The account read (`GET billing/usage`, as `planPriceNet`) and the plan card state what the
subscription pays per billing cycle at the version it is bound to, priced by the rules its contract
is frozen by — not the price the catalogue lists for new customers. After a new version of the plan
those are two numbers, and the card is where a subscriber checks the one on the next invoice. Where
no repository reads plan versions, the catalogue is the only reading there is and its price is
shown.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plan-change-preview.test.js`
    - a subscriber on an older version of the plan
        - is shown the price they pay › at the version they keep, in either rhythm, not the
          catalogue's
        - is shown the price they pay › as none in a rhythm the version they keep is not sold in,
          not as 0
        - is shown the price they pay › as none where the version they keep is sold under a special
          contract
        - is shown the price they pay › as unknown, not the catalogue's, where the version bound
          cannot be read
        - is shown the price they pay › as unknown where the version bound is a version of another
          plan
        - is shown the price they pay › and a change is refused with a code rather than quoted from
          the catalogue
        - is shown the price they pay › from the catalogue where no repository reads versions, or
          none is bound
- `packages/nest/tests/tenant-billing-controller.test.js`
    - getUsage states the price the subscription pays, as the plan preview reads it off the version
      bound
- `packages/ui-vue-tenant/tests/component/a-subscriber-sees-the-price-they-pay.test.ts`
    - the plan card
        - shows the price of the version the subscription is bound to, not the catalogue's
        - shows no price where the version bound has none in this rhythm, whatever the catalogue
          lists

<!-- END proof -->

### SC-SUB-020 — A newer version is offered, classified against the version bound

🔵 _(Superseded on 2026-10-05 by `SC-SUB-040`.)_ 💰 A subscriber whose plan has a newer version than
the one they are bound to can read it as an offer: both versions side by side — features, quotas and
the price in each rhythm — with the kind of offer and when a switch taken now would take effect. The
kind is decided by a rule against the version bound, not against the candidate's predecessor and not
by a flag set at publish: a feature missing or a quota lower takes something away, whatever the
price, and a switch would take effect at the end of the running term; otherwise a price higher in
any rhythm is more for more, taking effect at once; otherwise it is an improvement, taking effect at
once. The version offered is the one a booking made now would bind, by its validity window, and only
when it is newer than the version bound; it is offered only where the subscription could take it —
not ended, not on a plan kept for a special contract, sold in its rhythm, and with no change of plan
or rhythm still to land, since the offer is judged against what the subscriber will have. Every user
of the tenant can read the offer.

_Source:_ #357

### SC-SUB-021 — A newer version is taken by naming it, the way its kind says

🟢 💰 The tenant's administrator takes the offered version by naming it. An improvement and more for
more take effect at once, on the plan and in the rhythm the subscription has, with the term and the
period kept, and cost what any contract taking effect inside a paid period costs: the difference for
the rest of the period where the price in the subscriber's own rhythm is higher, nothing where it is
not. One that takes something away takes effect at the end of the running term, bound to the version
offered; it is refused like a downgrade while today's usage exceeds a quota it lowers, and refused
where the subscription ends, or the version stops being sold, before it would take effect. A version
ended after it was taken keeps the subscription on the version it has. The switch goes ahead only
while the version named is still the one offered — otherwise nothing changes and the offer as it now
stands comes back. Where contracts are frozen, a successor contract records the switch when it takes
effect, and the audit trail records who took it.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-counts-the-add-ons-that-run-on.test.js`
    - a version that takes something away
        - is scheduled where the plan and the add-on that runs on hold the usage
        - is refused one above what they hold, naming both together
        - is refused where the add-on ends with the term
        - is measured with the limits agreed specially
        - is not refused for a quota only an add-on that ends with the term brought
        - is refused for a quota it drops, also where the plan of the trial does not name it
        - with a quota ${what}, usage ${outcome}
- `packages/nest/tests/a-version-offer-is-taken.test.js`
    - an improvement and more for more are taken at once
        - an improvement binds the version offered on the plan and in the rhythm the subscription
          has
        - more for more is taken the same way
        - the term and the period are kept: no window is opened and the status stays
        - the successor contract is written from now and the account brought up to date
        - a subscription cancelled for later is switched, and its contract still ends then
        - the contract is composed before the switch as it is written with it: from now, in its
          rhythm, to its end
        - in a trial nothing is frozen and nothing charged
    - one that takes something away is taken at the end of the term
        - answers a subscription gone while it was being scheduled as the check does
        - scheduled for the term end and bound to the version offered
        - with what taking it agrees to: the terms named and the notice of its rhythm, now
        - the party is asked about the contract that runs from the term end
        - usage up to the lower quota fits
        - usage one above the lower quota is refused like a downgrade, with the numbers
        - a quota the version offered no longer carries allows nothing
        - an unlimited quota holds any usage
        - refused while the cancellation lands at the term end, since it would never happen
        - refused where the version offered stops being sold at the term end
        - taken where it is ended a moment after the term end
        - refused where its window closes the day before the term end, taken where it closes that
          day
        - taken where the cancellation lands after the term end
    - the switch goes ahead only while the version shown is still the offer
        - another version named is refused, carrying the offer as it stands
        - the offer it carries names the days of when it takes effect
        - no offer at all is refused the same way, carrying none
        - a subscription that moved before an immediate switch was written is told to reload
        - a version no longer offered when the write came is answered with the offer as it stands
        - and so is one that moved before a switch at the term end was recorded
        - a tenant with no subscription is told so
        - a tenant the contract freeze cannot name is refused before anything moves
    - POST billing/version-offer/accept
        - names the version shown, and nothing else is needed
        - names the kind of offer shown, where it does, as one of the kinds an offer has
        - a missing, empty or non-text version is refused
        - asks for the tenant administrator
        - switches the caller's own tenant and records who did it
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - a newer version that renames a feature and brings another, dearer by 3.00
        - is refused where the page showed one that waits for the end of the term, and taken as what
          it is
- `packages/nest/tests/pending-plan-materialization.test.js`
    - a scheduled switch to a newer version of the same plan binds that version
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - an offer is taken by posting the version shown, and the usage reloaded after
- `packages/ui-vue-tenant/tests/component/a-newer-version-is-offered-beside-the-plan.test.ts`
    - taking it
        - an improvement is taken by one click, and the page says so
        - an offer from a server that names no add-ons is taken all the same, naming none
        - more for more asks first, and closing the question takes nothing
        - one that takes something away asks first with the date, and is recorded for the term end
        - an offer that moved is replaced by the one that stands, and the refusal is in the app
          language
        - after a refusal the page shows the subscription as it now stands, not as it was read
        - a switch the new version would block lists each reason under the refusal
        - a refusal with no offer to show still says why

<!-- END proof -->

### SC-SUB-022 — A subscriber is told once of each newer version offered to them, when it is offered

🟢 Where the application turns version notices on, the administrators of a tenant hear of a newer
version of their plan once, through the application's own messages: when the offer appears beside
the plan (`SC-SUB-040`) — not when the version is published — so a version whose window opens later
is told when it opens, and a subscription with a change still to land is told once it has landed.
The notice carries what the offer shows: both versions side by side, the kind of offer and when a
switch would take effect. Each newer version is told once per subscription; nothing is repeated,
there is no reminder and nothing to decline. A notice the application could not send is tried
again by the next run, and one sent to nobody is kept as such rather than tried again; the platform
runs every quarter of an hour, unless the application runs it from a scheduler of its own. The two
cases a subscriber can hear twice: the process stops after the application sent the notice and
before it was recorded as sent, or the application takes longer than a quarter of an hour to answer
and another run takes the notice on meanwhile.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-subscriber-is-told-once.test.js`
    - a newer version offered to a subscriber
        - is told with the offer, and the record keeps to whom and how
        - is not told again by the next run
        - is told of each newer version it is offered, once each
        - whose window has not opened is told once it opens, not when it is published
        - is not told while a change is still to land, and is told once it has
        - is asked for only among subscriptions on older versions, so one already on it hears
          nothing
        - is told to every subscription it is offered to, each with its own tenant
    - a notice the application could not send
        - is tried again by the next run, and then kept as sent
        - that the application throws on before it answers fails like any other, and the run goes on
        - told to nobody is kept as sent to no one, and not tried again
        - sent but not recorded counts as sent, and is not sent again while its claim holds
        - is claimed at the moment it is taken, not when the run began
        - that the application answers only after the timeout stays held, and a late success is kept
          as sent
        - that fails only after the timeout is let go for the next run
        - held by another run is left to it
    - a run reads and writes across tenants inside the RLS bypass
    - turning version notices on
        - is refused over a usage port that cannot list subscriptions across tenants
        - is refused over a plan repository that cannot read a version
        - starts over ports that have both
    - the run every quarter of an hour
        - waits while the application is locked for maintenance
        - lets a run pass while the one before it is still sending

<!-- END proof -->

### SC-SUB-023 — Every notice to a subscriber is recorded: once, with when and to whom it went

🟢 🔒 Each notice is kept as a record of its own — the subscription, what it was about, what it said,
when it went out, to whom and through which channel — and there is one record per subscription and
subject however many instances send notices at the same time. The record outlives the
subscription, as the subscriber's account does.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/subscription-notice-mapping.test.js`
    - a notice read back
        - not yet delivered carries no delivery
        - delivered carries to whom and how, and nobody where nobody was told
        - whose recipients were forgotten keeps how many it went to, and since when
        - of every kind the platform sends is read back as that kind
        - that a booking ended by a change is read back as that kind, under the booking and the
          moment
        - that the contract of an activation is due is read back as that kind, with what it holds
        - of a kind the platform does not know is refused, naming the row
        - delivered without a readable delivery is refused, naming the row
- `packages/nest/tests/a-subscriber-is-told-once.test.js`
    - a newer version offered to a subscriber
        - is told with the offer, and the record keeps to whom and how
    - a notice the application could not send
        - told to nobody is kept as sent to no one, and not tried again
        - sent but not recorded counts as sent, and is not sent again while its claim holds
        - is claimed at the moment it is taken, not when the run began
        - that the application answers only after the timeout stays held, and a late success is kept
          as sent
        - held by another run is left to it
- `packages/nest/tests/the-notices-are-wired-where-tenants-are-served.test.js`
    - the record of the notices
        - with nowhere to keep it, the start is refused, naming the rule
        - the bundle's record, or one named, is enough
        - tenant billing wired by hand with a port and no record does not start, naming it

<!-- END proof -->

### SC-SUB-024 — A subscription keeps its plan version until the subscriber takes another

🟢 💰 Features, quotas and price stay those of the version the subscription is bound to — during the
term and across every renewal. A newer version is offered beside the plan (`SC-SUB-040`) and binds
only when the subscriber takes it (`SC-SUB-021`); no renewal, no change of rhythm and no job of the
platform moves a subscription to another version on its own, neither better nor worse. A change to
another plan binds that plan's version, the one its preview quoted.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-operator-runs-the-plan-catalogue.integration.test.js`
    - a tenant's own writes
        - a change that leaves the plan as it is › keeps the bound version when it moves only the
          rhythm
        - a change that leaves the plan as it is › a sale binds the version in effect
        - a change that leaves the plan as it is › a change to another plan is scheduled with the
          version it was quoted at, and bound to it
- `packages/adapter-prisma/tests/prisma-tenant-subscription-write.test.js`
    - PrismaTenantSubscriptionWriteAdapter
        - a change that leaves the plan as it is › keeps the bound version when it moves only the
          rhythm
        - a change that leaves the plan as it is › a sale binds the version in effect
        - a change that leaves the plan as it is › binds the version in effect where the
          subscription is bound to none
        - a change that leaves the plan as it is › a rebinding between its read and its write is not
          written over
- `packages/nest/tests/pending-plan-materialization.test.js`
    - a scheduled change keeps the version the subscriber is bound to where it leaves the plan as it
      is
- `packages/nest/tests/plan-change-preview.test.js`
    - a subscriber on an older version of the plan
        - is quoted the version they keep for a change of rhythm, and loses nothing by it
        - sees the price they pay as their current one when changing plan
        - is refused a rhythm the version they keep is not sold in, rather than quoted it free
        - is quoted from the catalogue where no repository reads versions
        - is quoted a change at a version the change can name › another plan at the version on sale
          now, priced from that version and named by it
        - is quoted a change at a version the change can name › the plan it stays on at the version
          kept
        - is quoted a change at a version the change can name › none where nothing reads versions,
          priced from the catalogue
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          priced from that version, with its quotas and features, and named by it
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          at the version they are bound to where that is on sale
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          as no change only where they are on that version already
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          by the year, which that version is sold in or not: ${what}
        - is shown the price they pay › at the version they keep, in either rhythm, not the
          catalogue's
        - is shown the price they pay › as none in a rhythm the version they keep is not sold in,
          not as 0
        - is shown the price they pay › as none where the version they keep is sold under a special
          contract
        - is shown the price they pay › as unknown, not the catalogue's, where the version bound
          cannot be read
        - is shown the price they pay › as unknown where the version bound is a version of another
          plan
        - is shown the price they pay › and a change is refused with a code rather than quoted from
          the catalogue
        - is shown the price they pay › from the catalogue where no repository reads versions, or
          none is bound
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - the plan line records the version the subscription is bound to
        - a tenant on v1 who books an add-on after v2 is published keeps v1

<!-- END proof -->

### SC-SUB-025 — A version is retired only off sale, and only where the operator's terms allow it

🟢 💰 Retiring a version announces to the subscriptions on it that they continue on a replacement the
operator names: a version on sale, of the same plan or of another, so a whole plan can be phased
out. The version retired has to be off sale, so nobody books it after the announcement; a price
increase therefore lets the new version start first and retires the old one after. It needs
`tenantBilling.orderlyRetirement.termsConfirmed` in `config/saas.yaml`, the operator's statement
that their terms carry the clause a retirement rests on: without it the administration does not
offer the action and the server refuses it with a code, and with it but nowhere to keep an
announcement the application does not start. A retirement that would reach nobody is refused too,
and so is one whose replacement has no price in the rhythm a subscription it reaches is billed in.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - retiring a version is offered
        - where announcements are kept and the terms are confirmed: routes and capability
        - while the terms are not confirmed: the routes, but no capability
        - not without ${without}: neither the routes nor the capability
        - not without the catalogue's operator routes, terms confirmed or not
    - terms confirmed to allow a retirement
        - with nowhere to keep one, the installation does not start, naming the setting
        - with a place to keep it, it starts
        - unconfirmed, it starts without one too
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the preview of a retirement
        - may name a version of another plan as the replacement
        - reports what would refuse the announcement, all of it at once › a version still on sale,
          on its last day too
        - reports what would refuse the announcement, all of it at once › but not one whose last day
          was yesterday
        - reports what would refuse the announcement, all of it at once › a version only scheduled
          for sale is not off sale either
        - reports what would refuse the announcement, all of it at once › a replacement that is not
          on sale: a draft, or one whose sale has ended
        - reports what would refuse the announcement, all of it at once › a replacement with no
          price in the rhythm a subscription is billed in
        - reports what would refuse the announcement, all of it at once › a replacement with no
          price in the rhythm a subscription will be billed in by then
        - reports what would refuse the announcement, all of it at once › but not one whose
          subscriptions are all billed in a rhythm it is sold in
        - reports what would refuse the announcement, all of it at once › nobody on the version to
          tell
        - reports what would refuse the announcement, all of it at once › several at once
        - is refused where the terms are not confirmed, before anything is read
    - announcing a retirement
        - refuses what the preview reports, with every blocker, and writes nothing
        - refuses where the terms are not confirmed, and writes nothing
- `packages/ui-vue/tests/an-operator-retires-a-version.test.js`
    - where retiring is offered
        - on a version no longer on sale, and on no other
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - retiring a version in the plan cockpit
        - is offered on the version no longer on sale, and on no other

<!-- END proof -->

### SC-SUB-026 — A retirement is announced for exactly the subscriptions the operator was shown

🟢 💰 Before announcing, the operator sees every running subscription on the version with the date
it would continue on the replacement, and every subscription it would not reach with the reason:
ended, cancelled for a date by then, moving to another plan or version by then, or told already by
an earlier announcement of this version, which stands — a subscription hears of a version's
retirement once. The announcement names the subscriptions shown. Where they are no longer the ones
it reaches, it is refused with the preview as it stands, rather than told to somebody the operator
has not looked at.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-takes-effect-at-a-term-end.test.js`
    - a subscription with a change of rhythm scheduled
        - counts its terms in the new rhythm from the day it lands, never inside the yearly term
        - keeps the old rhythm where the change lands after the effective date
        - is billed in the new rhythm where the change lands on the effective date
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the preview of a retirement
        - shows each running subscription on the version with its effective date
        - lists the subscriptions it does not reach, with the reason
    - announcing a retirement
        - accepts the subscriptions shown in any order
        - refuses when the subscriptions shown are ${name}, and writes nothing
        - a second announcement of the version leaves the subscriptions it told alone
        - one told of it more than a year ago is still left alone
- `packages/ui-vue/tests/an-operator-retires-a-version.test.js`
    - the retirement flow
        - announces behind the second factor, naming the replacement and whom it was shown
        - a preview that changed meanwhile replaces the one shown, and says so
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - retiring a version in the plan cockpit
        - shows the replacement, its price, the dates and whom it misses before anything is sent

<!-- END proof -->

### SC-SUB-027 — A retirement's date is the end of a term at least three calendar months away

🔵 _(Superseded on 2026-10-02 by `SC-SUB-035`.)_ For each subscription, the first end of one of its
terms that lies at least three calendar months after the announcement — never inside a term the
customer has paid for. Terms are counted in the subscription's own rhythm from the end of the
period running now; a subscription in its trial counts them from the end of the trial, and one with
a change of rhythm scheduled counts them in the new rhythm from the day it lands. The last day to
cancel without notice is the last whole UTC day before the date, since a term ends at the moment it
was booked.

_Source:_ #357

### SC-SUB-028 — A subscription is reached by a retirement at most once in twelve months

🟢 💰 A retirement that would reach a subscription told of another within the last twelve months is
refused, saying how many of its subscriptions that holds for.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - a subscription is reached at most once in twelve months
        - one reached eleven months ago holds the announcement back, counted
        - one reached exactly twelve months ago still does
        - one reached a moment longer ago does not
        - one whose notice reached somebody counts from then, though recorded long before
        - an add-on retirement it was told of counts as well
        - a notice still waiting for somebody to tell holds nothing back
        - a waiting notice goes out only twelve months after the subscription was told of another
        - counted in the installation’s zone
        - a waiting notice counts them in the installation’s zone too
        - a notice of another kind does not count

<!-- END proof -->

### SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept

🟢 💰 The announcement and one notice per subscription are written together, so there is no
announcement whose notices are missing, and then handed to the application's own messages: both
versions side by side with their prices, the date the subscription continues on the replacement,
and the last day it may cancel without notice. A notice the application could not send is sent by
the next run, which the platform runs every quarter of an hour. What is recorded is the notice as it
was told (`SC-SUB-023`).

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - announcing a retirement
        - keeps the announcement, records a notice per subscription and tells each
        - writes the announcement and its notices in one transaction
        - a notice that cannot be taken on is left for the next run, and the others are told
        - a notice whose sending and letting go both fail is counted as failed, not thrown
        - an audit entry that cannot be written does not make the announcement read as failed
        - a notice the application cannot send now stays recorded and goes out with the next run
    - the run that sends what an announcement could not
        - sends only retirement notices, and leaves one another run holds
        - a notice sent late names the date counted from its sending, and the day before it
        - a notice sent late names the day before its date in the installation’s zone
        - a notice sent after the ones before it counts from its own sending, not from the start of
          the run
        - a notice answered too late with nobody to tell is tried again, not recorded as told
        - a notice sent a minute late keeps the date it was announced with
        - a notice the application tells nobody of is tried again until somebody is told
        - says once a day, not on every run, that a notice still reaches nobody
        - tells nobody who has left the version, and still tells the others
        - tells nobody whom the retirement no longer reaches, and still tells the others
        - tells nobody whose contract has ended meanwhile, says so to the operator, and tells them
          once they have one
        - runs inside the bypass
    - the run every quarter of an hour
        - sends what an announcement could not after the offers, reading the clock as it starts
        - sends neither while the application is locked for maintenance

<!-- END proof -->

### SC-SUB-030 — A tenant sees the retirement of its version beside its plan

🟢 The plan section says when the subscription continues on which version of which plan, what that
version costs beside the one it is on, and until when it may be cancelled without notice — and says
the last of these again in the confirmation of a cancellation. What it says is the notice the
subscriber was told.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue-tenant/tests/component/a-retired-version-is-announced-beside-the-plan.test.ts`
    - a retired version, beside the plan
        - says when the subscription moves on, to which version, and what it costs then
        - is not shown where nothing is being retired
        - is said again in the confirmation of a cancellation

<!-- END proof -->

### SC-SUB-031 — A subscription continues on the replacement at the date it was told

🔵 _(Superseded on 2026-12-28 by `SC-SUB-060`.)_ 💰 At the date each subscription was told, the
platform moves it from the retired version onto the replacement, at the replacement's price in the
subscription's rhythm, keeping its period and its term. A run every quarter of an hour finds the
subscriptions whose date has come and that are still on the retired version, so a run that did not
happen — under a maintenance lock, on a stopped server — is caught up by the next. It leaves alone a
subscription that has ended by its date and one whose own scheduled change takes it off the version
by then; a change the subscriber scheduled for later survives the move, and one that only moves the
rhythm follows the subscription to the replacement's plan. A move and the contract it writes are
one: where the contract cannot be written, the move is put back — onto the retired version whether
or not it is still on sale, since undoing a move books nothing — so no subscription runs on the
replacement under the retired version's contract, unless putting it back fails as well. Each move is
written to the audit log as the platform's job. A move that cannot be made — no party for the
contract, a replacement that no longer takes bookings, a contract that cannot be written — is
recorded there once, tried again by every run, and the charge journal waits for it (`SC-PRIC-062`);
one that could not be put back either is recorded as such and not tried again, since the
subscription is no longer on the retired version.

_Source:_ #357

### SC-SUB-060 — A subscription continues on the replacement at the date it was told

🟢 💰 At the date each subscription was told, the platform moves it from the retired version onto the
replacement, at the replacement's price in the subscription's rhythm, keeping its period and its
term. A run every quarter of an hour finds the subscriptions whose date has come and that are still
on the retired version, so a run that did not happen — under a maintenance lock, on a stopped server
— is caught up by the next. It leaves alone a subscription that has ended by its date and one whose
own scheduled change takes it off the version by then; a change of the rhythm alone that was due
before the date comes first, and the move waits for it (`SC-CHG-052`), as for a step due on an
add-on before the date (`SC-CHG-055`). A change the subscriber scheduled for later survives the
move, and one that only moves the rhythm follows the subscription to the replacement's plan. A move,
the add-ons it ends and the contract that records it are written together, or none of them is, so no
subscription runs on the replacement under the retired version's contract. The contract keeps the
notice period and the terms the subscriber agreed to. Each move is written to the audit log as the
platform's job. A move that cannot be made — no party for the contract, a replacement that no longer
takes bookings, a contract that cannot be written, an account that cannot be charged up to the date
— is recorded there once and tried again by every run, and the account waits for it, the add-ons
included (`SC-PRIC-156`, `SC-PRIC-154`). A run that comes only after the subscription has ended
still makes the move, and the period from the date is charged at the replacement's price, and the
add-ons at what they cost beside it; its contract begins before the end and ends with the
subscription, and none begins after it. Where it stops: a subscription ended at once has no contract
left to succeed, and is not moved; its time from the date is charged as `SC-PRIC-156` says. A tenant
who ends it so themselves has a due move made first
(`SC-CHG-051`).

_Source:_ #357, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next run writes the move whole
        - two runs at once: one moves and charges once, the other waits and finds nothing due
        - an add-on booked just before the date: the run waits, decides again, and its contract
          names it
        - the move first: an add-on booked waits, is asked again, and joins the contract of the
          replacement
        - a run after the subscription ended: the last month is charged at the replacement, once
        - two renewals before the run: an add-on costs what it costs beside the replacement
        - the account charged at the moment of the run: each month once, and at that price
        - a deletion while the move is due: each month since costs the lower price, of the plan and
          the add-on
        - a cancellation on the last day beside the run, ${order}: one move, the last month charged
          once
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next run writes the move whole
        - two runs at once: one moves and charges once, the other waits and finds nothing due
        - an add-on booked just before the date: the run waits, decides again, and its contract
          names it
        - the move first: an add-on booked waits, is asked again, and joins the contract of the
          replacement
        - a run after the subscription ended: the last month is charged at the replacement, once
        - two renewals before the run: an add-on costs what it costs beside the replacement
        - the account charged at the moment of the run: each month once, and at that price
        - a deletion while the move is due: each month since costs the lower price, of the plan and
          the add-on
        - a cancellation on the last day beside the run, ${order}: one move, the last month charged
          once
- `packages/nest/tests/a-cancellation-that-has-landed-makes-the-move-that-was-due-first.test.js`
    - a cancellation while a retirement’s move is due and not made
        - ${when}, and December costs 52
- `packages/nest/tests/a-change-and-a-move-are-both-made-after-the-end.test.js`
    - both runs come only after the subscription ended
        - ${what}: both are made, each month at its price, and once
- `packages/nest/tests/a-contract-ends-when-the-subscription-does.test.js`
    - a contract ended after the end of its subscription
        - ${what}: in force until the end and not after, and not closed
        - declared at that very moment: closed
- `packages/nest/tests/a-due-move-is-made-before-what-ends-the-subscription.test.js`
    - the end of an add-on alone
        - comes after the move, and the tenant is asked again once
        - is not held up by a move that cannot be made
    - what leaves a due move to its run
        - a cancellation to the end of the period
- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where retiring is wired, it also takes effect
        - the run that moves subscriptions at their date, and the switch, are there
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - the move at the date
        - moves a subscription still on the version retired, keeping its term and what it scheduled
        - records the move under the platform job, naming both versions
        - moves nothing before the date, and catches up a run that did not happen
        - leaves a subscription that has ended by its date, and moves one that ends after it
        - leaves a subscription whose own change takes it off the version by its date
        - moves a trial without a contract or a charge: both come when it converts
        - a subscription that changed between the read and the write is left to the next run
        - a replacement the write refuses is a failure, recorded once however often it is tried
        - a failure two runs at the same moment find is recorded once between them
        - a failure the audit log could not take is recorded by the next run
        - moves nothing whose notice has reached nobody, however late it is
        - a tenant without a subscriber to name is not moved at all
        - the party is asked about the contract the move then writes
        - a subscriber the tax adapter supports no treatment for is not moved, and the failure says
          so
        - a subscriber whose invoice address is incomplete is not moved, and the failure names the
          empty fields
        - a tenant whose contract cannot be written is not moved, and the run goes on
        - a tenant whose add-ons cannot be read is not moved, named in the audit log, and the run
          goes on
        - a tenant whose subscription store throws is not moved, and the run goes on
        - each tenant is moved under its own lock, and one whose store throws there leaves the next
          moved
        - a change of rhythm scheduled between the read and the write is left to the next run
        - a subscription already on the replacement is left alone
        - runs across tenants: the write is made inside the bypass
        - the quarter-hour run moves what is due after the notices, and pauses under maintenance
- `packages/nest/tests/a-retirements-move-and-its-contract-are-one.test.js`
    - what the months cost once the move and its contract are one
        - on time: DMS ends, and December costs the replacement
        - Signing booked in another tab as the run decides: moved in the same run, beside it
        - a run ${nights} nights late charges December once, and nothing of the DMS it ends
        - an add-on cancelled for later has ended when the run comes: the contract names it for the
          month it ran, which is charged once
        - from 49 to 55 on 1 February with ${what}, moved on ${run}: January to May cost ${total}
    - a move that cannot be written leaves nothing of it, and the next run makes it
        - the store fails at the ${place}
        - something booked before every attempt: recorded as moved, and made by the next run
    - what the contract of the move names
        - a code redeemed as the run decides
        - the tax decided once the subscriber moved to another country
        - the notice the subscriber agreed to, whatever the file names today
        - the end of a subscription cancelled for later
        - the version told of, where another is on sale by now
        - an add-on at the price its version has beside the replacement, whatever the installation’s
          own source says
        - no add-on without a price there: the move stays due, and is recorded once for each add-on
    - a run that comes once the subscription has ended
        - charges the last month at the replacement’s price, under a contract that ends with the
          subscription
        - leaves the change scheduled for the day after it to be made next, at that plan’s price
        - is not made for one ended at once, which leaves no contract to succeed
    - a move that ends in no contract
        - in a trial
        - without an account it still ends in one
    - two runs at once: one move, one contract

<!-- END proof -->

### SC-SUB-054 — A retirement's move ends, on its date, the add-ons the replacement includes

🔵 _(Superseded on 2026-12-28 by `SC-SUB-061`.)_ 💰 Where a retirement moves a subscription onto the
replacement on its date, every add-on running beside the plan that the replacement holds whole
together with the add-ons that stay ends on that date — also where the run that moves it comes
later, and never before the booking began — chosen as a plan change made now chooses them
(`SC-CHG-039`). The contract of the move names each end, and a period already charged for the add-on
from that date is credited on the invoice of the move, beside the plan's period from the date: DMS
at 15 a month, charged for February before the move ran, leaves 55.00 less 15.00, so 40.00, on one
invoice. An add-on cancelled for later ends on the date where the booking store can bring its end
forward, and runs to its own day where it cannot. The operator's preview of a retirement counts the
subscriptions that hold such an add-on as a warning (`RETIREMENT_REPLACEMENT_ENDS_ADD_ONS`), not as
something that stops the announcement, and the notice names to the subscriber the add-ons that end
on the date and those that run to a day of their own — as they stand when it is told; what ends is
read again on the date. An add-on that cannot run beside the replacement still stops the
announcement (`SC-SUB-037`). Where the add-ons cannot be read or ended, or the contract of the move
cannot be written, the move goes back with the add-ons already ended and stays due for the next run,
with the audit reason `add-ons-not-ended` where that was why; a failure for one subscription names
it and leaves the others moving.

_Source:_ #539

### SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes

🟢 💰 Where a retirement moves a subscription onto the replacement on its date, every add-on running
beside the plan that the replacement holds whole together with the add-ons that stay ends on that
date — also where the run that moves it comes later, and never before the booking began — chosen as
a plan change made now chooses them (`SC-CHG-054`). An add-on booked after that date counts from its
booking: what it includes ends then, not on the date, and is credited as of then, not on the invoice
of the move. Where a change of plan scheduled for a later day is due as well when the move is made,
an add-on booked from that day on counts beside the plan it changes to, so the change weighs it and
the move does not. So does another change of plan the subscriber schedules in its place, as it is
made; a plan they move to at once ends what it includes itself (`SC-CHG-054`). Once no change of
plan is to come any more and they stay on the replacement — they chose their plan in place of the
change, whether or not it was due and however often they chose in between, or cancelled so that the
change is never made — the add-ons count from that moment on beside the replacement, and one it
includes ends then, not before. Where the store cannot end it then, it runs on until they next
choose their plan, activate it or cancel. Where they activate the plan they are on instead, the
add-ons count beside the version the activation binds (`SC-CHG-054`). Where the subscriber replaced
the change before the move was made, nothing is left to it: the move counts each booking since its
date from that booking, as one made on the date does. One cancelled or ended since the date holds
nothing any more when a later run weighs it, so another that only it included runs on, or ends with
a later booking. The contract of the move names each end, and nothing of it is charged from that
date, whenever the move is made (`SC-PRIC-154`): with DMS at 15 a month and a replacement at 55 from
1 February, February costs 55.00. Of a period of the add-on that began before the date and was
charged, the rest from the date is credited on the invoice of the move. An add-on cancelled for
later ends on the date where the booking store can bring its end forward, and runs to its own day
where it cannot. The operator's preview of a retirement counts the subscriptions that hold such an
add-on as a warning (`RETIREMENT_REPLACEMENT_ENDS_ADD_ONS`), not as something that stops the
announcement, and the notice names to the subscriber the add-ons that end on the date and those that
run to a day of their own — as they stand when it is told; what ends is read again on the date. An
add-on that cannot run beside the replacement still stops the announcement (`SC-SUB-037`). Where the
add-ons cannot be read or ended, or the contract of the move cannot be written, nothing of the move
is written, the add-ons run on, and it stays due for the next run, with the audit reason
`add-ons-not-ended` where that was why; a failure for one subscription names it and leaves the
others moving.

_Source:_ #539, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-that-has-landed-makes-the-move-that-was-due-first.test.js`
    - December costs 52 where a cancellation has landed as it is declared
        - and Planner was booked since a change to ECO, which it settles: no add-on ends
- `packages/nest/tests/a-late-run-weighs-each-add-on-from-its-booking.test.js`
    - Plus, which holds DMS, booked after the date of ${due}
        - costs what it does on the day: made ${when}
    - an add-on that ${due} holds only with one booked after its date
        - ends as that one is booked: made ${when}
    - add-ons booked after the date of ${due}
        - count each from its own booking: one is held whole with the next
        - end none where one was cancelled since, which is gone on a day of its own
        - what
    - an add-on ended as of a later booking is credited as of then, not on the invoice of ${due}
    - a choice refused for the change that could not be made weighs nothing left to it
    - nothing left to a change is weighed while that change is still to come
    - nothing left to a change is weighed once the subscription has ended
    - an add-on booked after the dates of ${what}
        - counts beside the plan of the change alone: made ${order}
    - Planner booked while a move of 1 December and a change to ECO of the 2nd are due
        - leaves Office running, and a month costs 54: made ${order}
        - booked ${when}
    - a move beside ${what}
        - weighs every booking since: made ${when}
    - a click on BUSINESS that changes nothing, while the change to ECO is still to come
        - leaves Office running, and a month costs 54: ${what}
    - a tenant who takes the place of a due change that no run makes
        - pays Office until they choose: ${what}, and the tenant ${does}
        - pays Office until they choose ECO again and then STANDARD after all: ${what}
        - has Office weighed at each choice: ${what}
        - keeps Office to its own day at every choice: ${what}
        - has Office weighed at the next choice where the store failed at the one before
        - has Office weighed where they activate the version they are on after the store failed at a
          choice
        - pays Office until they activate the plan they stay on: ${what}
        - pays Office until they activate the plan they stay on, ${what}
        - pays Office until their cancellation settles the change to ECO they chose again: by
          ${rhythm}
        - has Office weighed by ECO where their cancellation lands after it: none ends
        - has Office weighed by the change they schedule in its place: none ends for ECO
        - pays Office to the booking that ends it where the move was made on the day
        - pays Office on where the store fails as they stay, at the ${place}, and is not held up
        - keeps Office where another request cancels Planner as it is weighed
        - keeps every add-on the plan they stay on does not include
        - has no add-on ended by the end of the subscription, which ends them all
    - a choice in place of a change that was never due
        - ends nothing and takes no lock for it: ${what}
        - is made where the installation retires no versions
    - ECO chosen again for the new year, with the move of 1 December made before it
        - ends Office with the booking of Planner: made ${what}
- `packages/nest/tests/a-retirement-move-ends-the-add-ons-it-includes.test.js`
    - the move at the date ends the add-ons the replacement includes
        - DMS ends on the date, its end is recorded and named in the contract, and nothing of it is
          charged from the date (Example H)
        - no period of DMS from the date is charged before the move, and the invoice holds the
          replacement’s first period alone (Example H)
        - a run that comes days late ends DMS on the date all the same, and nothing of it is charged
          from there
        - an add-on held twice before ends as well, as does one under a minimum term (Example M)
        - one cancelled for a later day ends on the date, brought forward
        - one cancelled for a later day that the store cannot bring forward runs to that day, and
          nothing is recorded (N4a)
        - one booked after the date, before a run that comes late, ends when it began and never
          before
        - one that ends on the date or before is left as it is
        - an add-on the replacement ${what} runs on
        - an add-on set to continue, from the date, on a version the replacement includes only in
          part runs on
        - one set to continue on that version only after the date ends on the date
        - an add-on whose own retirement moves it, by the date, onto a version the replacement
          includes only in part runs on
        - one its retirement moves only after the date ends on the date
        - one its retirement moves onto that version, and a switch it took then moves on to one the
          replacement includes, both by the date, ends on the date
        - an add-on whose version cannot be read runs on, and the subscription moves
        - a trial moves with DMS ended on the date, and nothing recorded or credited
        - a second run ends nothing more and records nothing more
    - a move whose add-ons cannot all be ended stays due
        - where the contract cannot be written, nothing of the move is written; the next run makes
          all of it, recording the end once
        - an add-on that turns out cancelled at every attempt leaves the subscription on the version
          retired, and is recorded
        - a store that fails leaves the subscription on the version retired with DMS running, and
          the failure is recorded
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - the move at the date
        - a tenant whose add-ons cannot be read is not moved, named in the audit log, and the run
          goes on
        - a tenant whose subscription store throws is not moved, and the run goes on
- `packages/nest/tests/a-retirements-move-and-its-contract-are-one.test.js`
    - what the months cost once the move and its contract are one
        - on time: DMS ends, and December costs the replacement
        - Signing booked in another tab as the run decides: moved in the same run, beside it
        - a run ${nights} nights late charges December once, and nothing of the DMS it ends
        - an add-on cancelled for later has ended when the run comes: the contract names it for the
          month it ran, which is charged once
        - from 49 to 55 on 1 February with ${what}, moved on ${run}: January to May cost ${total}
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the subscriptions that run without a contract
        - are not reached, and the operator is shown them with the reason
        - are not looked for where no subscription is on the version
        - are named with what keeps them from the date first, where something else does
        - are reached in a trial, whose contract is written when it converts
        - are all reached where the platform writes no contracts
        - leave an announcement nobody to tell where every subscription is one
        - hear nothing of the announcement
- `packages/nest/tests/what-an-add-on-costs-from-a-retirements-date.test.js`
    - what a move left to a change that is never made is written when the tenant acts
        - each month is charged once and at its price: moved ${moved}, choosing ${chosen} on
          ${on.slice(0, 10)}
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - a retirement whose replacement includes an add-on some subscriptions hold
        - says so as a warning, not a refusal, and the announcement still goes
        - in German, in the cockpit’s words
        - beside a blocker, says both apart, and the blocker alone holds the announcement back
        - says nothing where no add-on ends, from this server and from one that names no warnings
- `packages/ui-vue-tenant/tests/component/a-retired-version-is-announced-beside-the-plan.test.ts`
    - what the move on the date does to the add-ons beside the plan, if the tenant does nothing
        - names an add-on the replacement includes, with the date it ends on and no amount
        - names the last day of one cancelled for after the date, which runs on to it
        - names both, the one that ends first
        - says nothing of add-ons where none ends, from this server and from one that names none
        - in English, as the move, not as the switch the card offers
        - stands apart from what switching now does: on the date by itself on the card, with its
          credit in the question

<!-- END proof -->

### SC-SUB-062 — A retirement names what each add-on costs from its date

🟢 💰 An add-on can cost another amount beside the replacement than beside the version retired, and
from the date it is charged that (`SC-PRIC-154`). The subscriber reads it before the date, dearer
and cheaper alike: in the notice, in the reminder, on the card beside the plan, and, for an add-on
booked once the retirement has been told, in the booking dialog before confirming. Each names the
add-on, its price from then with its rhythm, and the first day of the add-on's first period that
costs it, which need not be the day the plan moves; the first three name the price until then as
well. The operator's preview holds the same for each subscription reached.

The notice and the operator's preview say it of the add-ons as they stand when they are made, the
reminder as they stand when it is sent, and the card repeats the notice. A reminder also goes out
where only an add-on gets dearer and the plan costs nothing more, beside the cases `SC-SUB-034`
names; one that only gets cheaper is no reason for it.

Where it stops:

- an add-on that ends with the move, or before a period at the new price begins, is not among them,
  and neither is one whose version cannot be read;
- where a change of the subscriber's own takes the subscription off the version by the date, the
  booking dialog names no price from it;
- the prices are those of the catalogue, before a promo code or a special term;
- a notice recorded before the platform named these prices stays as it was sent, so the card that
  repeats it names none; the reminder does;
- the message itself is the application's, which is handed the add-ons with the notice
  (`addOnsRepriced`).

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-booking-fits-every-plan-ahead.test.js`
    - the preview of a booking on a version being retired
        - names the plan and version it continues on, and what the add-on costs from then
        - names a dearer price as well
        - names the date in a trial, whose periods begin once it ends
        - booked after the date, before the move is made: names the end of the first period, which
          costs what is shown
        - names nothing where nothing changes for the add-on
        - names nothing where the subscription ends, or leaves the version, by then
        - names nothing of a booking it refuses
- `packages/nest/tests/a-retirement-reminds-once.test.js`
    - a reminder of a retirement, for the add-ons beside the plan
        - is sent where only an add-on gets dearer, and names every add-on whose price changes as
          they stand now
        - is not sent where an add-on only gets cheaper: staying put costs nothing
        - names the cheaper add-on as well where the plan is what gets dearer
        - names them where the notice was recorded before it named any
        - is sent for a dearer plan from such a notice, though nothing reads the add-ons anew
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the add-ons that cost another amount beside the replacement
        - are named to the operator and to the subscriber, dearer and cheaper alike, with both
          prices, the rhythm and the day
        - are priced in the rhythm of the booking, not in the plan’s
        - name the first day of the add-on’s own period, where that begins after the date
        - name that day in the installation’s zone
        - are not named where they end with the move, or before a period of theirs begins at the new
          price
        - are not named beside a newer version of the same plan, which prices no add-on otherwise
        - are priced on the version each runs on by then, and one that cannot be read is left out
        - are told as they stand when a notice that waited is sent
- `packages/ui-vue-tenant/tests/component/a-booking-names-its-price-from-a-retirements-date.test.ts`
    - the booking dialog, while the plan version is being retired
        - says from when the add-on costs what beside the replacement, by the name of its plan
        - says it in English, by the plan’s key where no name is known, and in the rhythm booked
        - says nothing where the price stays, nor for a server that does not state it
- `packages/ui-vue-tenant/tests/component/a-retired-version-is-announced-beside-the-plan.test.ts`
    - what each add-on costs from the date, on the card
        - is said for each add-on, dearer and cheaper, in its own rhythm and from its own day
        - is said in English
        - is not said where no add-on costs another amount, nor by a server that does not state it

<!-- END proof -->

### SC-SUB-055 — A retirement reaches nobody who has no contract

🟢 💰 A subscription can run without a contract: it dates from before the installation wrote any, or
its last one ended and none followed. Nobody agreed to its plan's price. Told "your plan costs 52
from 1 January" it would hear of an agreement it never made, and the move would write that contract
and charge it. So a retirement — of a plan version, or of an add-on version a booking of it is on —
leaves out a subscription with no contract in force and none that begins later, beside those
`SC-SUB-026` and `SC-BUN-039` leave out, and shows it to the operator with the reason
(`no-contract`). It is not told, and where its contract ended only after the announcement, a notice
still waiting is not sent and no reminder goes out. The move asks again on the date: with no
contract in force then, the subscription stays on the version retired, charged nothing, the move is
written to the audit log once with the reason `no-contract`, and every run asks again, so the first
one after a contract is in force moves it. However late a move is made, its contract prices from the
date told or, where no contract was in force then, from the first one after it, which its
confirmation names; and a period that lies wholly between two contracts is charged by none. With a
contract run out on 20 November, a replacement at 99 from 1 December and the next contract written
on 5 January, December costs nothing and January 99. Run out only on 10 December, it costs December
99 as well, charged once the move is made. Until then, and so for good where no contract follows,
nothing from the date on is charged, the add-ons included (`SC-PRIC-154`). A period that began
before the date stays at the version retired, also where the next contract is written in it after
the date. A contract that begins later does not count on the date: the move waits until it has
begun, rather than write one for the time until then. A trial is told and moved as before, since its
contract is written when it converts.

Where it stops: an installation whose platform writes no contracts tells and moves every
subscription; and until the subscription has a contract or leaves the version, it counts among the
overdue moves and holds the replacement's end back as they do (`SC-PLAN-029`).

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-that-ends-after-the-date-costs-the-same-late.test.js`
    - a step made late, whose tenant lost their contract after its date
        - ${due}, whose contract ${gap}: made ${made}
        - an add-on ${what} costs ${december} for December: ${due}
        - two gaps after the date, the month between the contracts alone is free: ${due}
        - its confirmation names 1 December, the day the price holds from: ${due}
        - a change that took effect in a gap charges that one, and none after the next contract:
          made ${made}
    - a move that is due once the contract has ended
        - leaves December uncharged, Warehouse as well, while no contract follows
        - charges each month once where the next contract does come, months later
        - a contract from 20 December to 11 February in between, and the move made ${when}
        - nor is it charged before the tenant is erased then, and the preview names nothing
        - ended at once with the subscription, before any run came: December costs the lower price,
          49 of 99 and 3 of 5
        - the server log says that the account waits where the contract ended on ${lost.slice(0,
          10)}: ${waits}
- `packages/nest/tests/a-late-move-charges-no-time-without-a-contract.test.js`
    - a move made late charges what the tenant was under a contract for
        - under none ${when}: ${charged.join(' / ')}
        - nor January, wholly in a gap after the date, though the contract prices from December
        - with two gaps, it prices from the contract between them, and charges no month in the
          second
        - a month that began before the date stays at the version retired, though the new contract
          is written after it: moved ${when}
        - made once the subscription has ended, it charges the month it ended in alone
- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where retiring is wired, it also takes effect
        - what announces and reminds asks who has a contract, over the contracts the platform writes
- `packages/nest/tests/a-retirement-move-ends-the-add-ons-it-includes.test.js`
    - a subscription that runs without a contract on the date
        - is not moved and not charged, and the operator is told why once, however often the run
          comes
        - is moved by the run that comes once one is concluded, under its successor
        - is not moved where its contract begins later, and is moved under it once it has begun
        - is not moved where its contract ends while the run decides
        - is not moved where its contract ends as the run writes the move’s, and DMS runs on
- `packages/nest/tests/a-retirement-reminds-once.test.js`
    - the one reminder of a retirement
        - reminds nobody whose contract has ended since it was told: it is not moved
- `packages/nest/tests/a-successor-replaces-the-contract-in-force.test.js`
    - a contract a run writes in nobody’s place
        - is refused with SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED where none is in force, and nothing
          is written
        - is refused so by the freeze that writes it, which writes nothing
        - is refused where the contract in force ends as the freeze writes over it, and nothing is
          created
        - succeeds the contract in force
- `packages/nest/tests/an-activation-whose-contract-failed-is-charged-from-its-first-day.test.js`
    - a subscription without a contract from before is given none, and is charged nothing
- `packages/nest/tests/an-add-on-booking-is-reminded-once.test.js`
    - the one reminder of an add-on retirement
        - reminds no booking whose subscription runs without a contract by now: it is not moved
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the subscriptions that run without a contract
        - are not reached, and the operator is shown them with the reason
        - are not looked for where no subscription is on the version
        - are named with what keeps them from the date first, where something else does
        - are reached in a trial, whose contract is written when it converts
        - are all reached where the platform writes no contracts
        - leave an announcement nobody to tell where every subscription is one
        - hear nothing of the announcement
    - the run that sends what an announcement could not
        - tells nobody whose contract has ended meanwhile, says so to the operator, and tells them
          once they have one
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the add-ons of subscriptions that run without a contract
        - are not reached, and the operator is shown them with the reason; a trial’s is
        - are told nothing by a notice still waiting once their contract has ended

<!-- END proof -->

### SC-SUB-063 — A first contract ends with its subscription, and none begins once that is over

🟢 💰 A tenant books an add-on and ends the subscription in the same moment, and the contract that
follows the booking is still to be written. No contract ran for the end to be written into, and
none told whoever writes this one of the end: written as decided, it would run on for good, the
tenant could not come back until an operator ended it, and would never be deleted. So a first
contract is written for the subscription as it stands when it is written, read under the lock on
it. For one that is over as the contract would begin, none is written: refused with
`SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED` and charged nothing, and after a booking or an activation
nothing is reported as failed. For one that ends later, by a cancellation or an end at once, the
contract ends there, whatever its caller knew. An add-on booked on 16 November beside a subscription
ended at once on 19 November is charged for those three days, whichever of the two came to its
contract first.

A return that finds a contract written meanwhile is refused with `SUBSCRIPTION_CONTRACT_CHANGED`,
and nothing of it is written: two contracts would run beside each other from its first day.

Where it stops: where the platform finds no subscription, or one that records no end, the end the
caller names stands; and a first contract an application writes through the contract service
itself, past the freeze, ends where the application says.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-contract-ends-with-its-subscription.integration.test.js`
    - a first contract and an end at the same moment, against PostgreSQL
        - the subscription ended ${when} its start, once it was composed: none is written
        - the subscription ended a moment after its start: it is written with that end
        - the subscription was cancelled for a later day once it was composed: it ends on that day
        - it has the lock first: the end waits, and ends it
        - two at once: the second waits and succeeds the first, and one runs
        - the tenant came back meanwhile: none is written beside the contract of the return
        - its end cannot be written: no contract stays
- `packages/adapter-drizzle/tests/integration/a-return-beside-a-deletion.integration.test.js`
    - a tenant coming back while another contract of it is written, against PostgreSQL
        - alone: the return writes its contract
        - one committed once the return began to write: refused, and nothing of the return stands
        - one written under the lock on the subscription: the return waits, finds it and is refused
- `packages/adapter-prisma/tests/integration/a-contract-ends-with-its-subscription.integration.test.js`
    - a first contract and an end at the same moment, against PostgreSQL
        - the subscription ended ${when} its start, once it was composed: none is written
        - the subscription ended a moment after its start: it is written with that end
        - the subscription was cancelled for a later day once it was composed: it ends on that day
        - it has the lock first: the end waits, and ends it
        - two at once: the second waits and succeeds the first, and one runs
        - the tenant came back meanwhile: none is written beside the contract of the return
        - its end cannot be written: no contract stays
- `packages/adapter-prisma/tests/integration/a-return-beside-a-deletion.integration.test.js`
    - a tenant coming back while another contract of it is written, against PostgreSQL
        - alone: the return writes its contract
        - one committed once the return began to write: refused, and nothing of the return stands
        - one written under the lock on the subscription: the return waits, finds it and is refused
- `packages/nest/tests/a-first-contract-stands-with-its-subscription.test.js`
    - an add-on is booked and the subscription ended at once, its contract still to be written
        - at the same moment, under the contract it is on: that contract is the last, nothing is
          charged after it, and nothing is logged
        - at the same moment, under no contract: none is written, and nothing is charged
        - three days later, ${under}: the time it was used is charged as where the contract came
          first
        - a change of plan in its place is refused, the subscription having moved, and writes no
          contract
        - a cancellation for 1 December in its place: the contract of the booking ends on that day,
          and so does what is charged
    - where a first contract ends, by what its caller read and what the subscription records
        - ${what}: ${until?.toISOString().slice(0, 10) ?? 'it runs on'}
        - a subscription ${what}: refused, and nothing is written
        - asked for twice, as a call that is repeated does: one contract
    - a first contract and an end at the same moment
        - the subscription ended ${when} its start, once it was composed: none is written
        - the subscription ended a moment after its start: it is written with that end
        - the subscription was cancelled for a later day once it was composed: it ends on that day
        - the cancellation it was composed for is withdrawn: it runs on
        - it has the lock first: the end waits, and ends it
        - two at once: the second waits and succeeds the first, and one runs
        - the tenant came back meanwhile: none is written beside the contract of the return
- `packages/nest/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - a contract written beside a return, or on its way since before the end
        - one ${name}, written once the return is being written: refused, and all of the return
          taken back
        - one that is over by the return, written once the return is being written: the tenant comes
          back
        - the first contract of a change made before it, ${name}: the tenant can come back
        - the first contract of a change made before it, ${name}: the tenant is deleted on its day

<!-- END proof -->

### SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all

🟢 💰 Whether a trial is paid for — a payment method entered, a plan chosen — is the application's
rule, so SaaSiCat converts none by itself: the application calls once its own rule says so. What the
conversion takes is one piece. The subscription, its contract, the first period of the plan and of
each add-on, and the first charges are written together, and where one of them cannot be written,
none is: with one missing, the tenant would use what nobody charges.

A trial that still runs, one that was cancelled, a subscription that has ended and one that never was
a trial are refused, and so is a conversion whose contract cannot be concluded: no subscriber, a tax
the installation cannot decide, a plan or an add-on not sold as it was booked. A refusal writes
nothing, and a later call converts the trial once the reason is gone. What another request does to
the subscription or an add-on at the same moment counts whole or not at all.

A trial converts once. A second call, at the same moment or a month later, writes nothing and answers
the period and the contract that stand, so a job may repeat it.

Where it stops: an installation that keeps no contracts, no journal or no add-ons converts without
them; and the audit entry follows the conversion, which stands where the entry cannot be written.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-conversion-beside-another.integration.test.js`
    - a trial converted beside another request of its tenant, against PostgreSQL
        - two calls at once: one converts it, the other waits and answers the same contract
        - the conversion first: a cancellation waits, and ends the subscription with the month paid
        - a cancellation ${declared} first: the conversion waits, and is refused with nothing
          charged
        - the conversion first: an add-on booked waits, is in the contract and is paid once
        - an add-on booked first: the conversion waits, and pays it under its contract, once
    - a trial converted while one of its add-ons changes, against PostgreSQL
        - an add-on cancelled meanwhile is neither in the contract nor paid
        - an add-on whose cancellation was taken back meanwhile is in the contract, and paid
        - an add-on moved to its next version meanwhile is paid at the price of that version
        - an add-on cancelled as its first period is opened refuses the call, and the next one
          leaves it out
    - a trial converted whole or not at all, against PostgreSQL
        - a contract that cannot be written leaves the trial as it was, and the next call converts
          it
        - a charge that cannot be written leaves the trial as it was, and the next call converts it
- `packages/adapter-prisma/tests/integration/a-conversion-beside-another.integration.test.js`
    - a trial converted beside another request of its tenant, against PostgreSQL
        - two calls at once: one converts it, the other waits and answers the same contract
        - the conversion first: a cancellation waits, and ends the subscription with the month paid
        - a cancellation ${declared} first: the conversion waits, and is refused with nothing
          charged
        - the conversion first: an add-on booked waits, is in the contract and is paid once
        - an add-on booked first: the conversion waits, and pays it under its contract, once
    - a trial converted while one of its add-ons changes, against PostgreSQL
        - an add-on cancelled meanwhile is neither in the contract nor paid
        - an add-on whose cancellation was taken back meanwhile is in the contract, and paid
        - an add-on moved to its next version meanwhile is paid at the price of that version
        - an add-on cancelled as its first period is opened refuses the call, and the next one
          leaves it out
    - a trial converted whole or not at all, against PostgreSQL
        - a contract that cannot be written leaves the trial as it was, and the next call converts
          it
        - a charge that cannot be written leaves the trial as it was, and the next call converts it
- `packages/nest/tests/a-trial-converts-whole-or-not-at-all.test.js`
    - a trial whose conversion cannot be written whole stands as it was
        - where ${what} cannot be written, nothing is, and a later call converts it whole
        - where ${what} is no longer what was read as it is written, nothing is
    - what refuses the contract refuses the conversion
        - a tenant without a subscriber
        - a tax the installation cannot decide, for ${what}
        - a plan version the application’s source cannot name is an error, and nothing is written
    - what moves between the reading and the writing is decided again
        - a cancellation: the conversion is refused, and the trial stays cancelled
        - a longer trial: it still runs
        - a change of plan: the plan it moved to is contracted and charged
        - ${what}: it is ${isPaid ? 'paid with the plan' : 'left out'}
        - an add-on moved to another version: that one is named and charged
        - a contract concluded: it stands, and none is written beside it
        - a second conversion of the same trial: one of them converts it, the other finds it done
        - what moves again each time leaves the trial as it is, to be called again
    - what an installation does not wire, the conversion goes without
        - without contracts it converts and writes none, its add-on with a first period
        - without a journal it writes the contract and charges nothing
        - without add-ons of the platform’s, the contract names what the application’s source says
          is booked
    - what follows a conversion that stands
        - an audit log that is down is logged, and the conversion answered
- `packages/nest/tests/a-trial-that-ran-out-is-converted-by-the-application.test.js`
    - which trials are converted
        - ${what} is refused with ${code}, and nothing is written
        - a trial cancelled while it runs is refused as cancelled, since no later call converts it
        - a second before it ends, a trial is refused
        - ${when}, a trial converts, paid from its end
        - a trial converted before, ${what}, is answered with what stands
        - one converted before without a contract and without a period on record names neither
        - called twice, the second call writes nothing and names the contract and the period of the
          first
        - a tenant is converted alone: another’s call finds no subscription, and this one’s trial
          stands
    - a plan or an add-on that cannot be contracted as it was booked
        - ${what} refuses the conversion with ${code}
        - a scheduled change whose version cannot be read is an error, and nothing is written
        - a plan not sold in the rhythm of the trial refuses the conversion
        - an add-on whose version cannot be read is an error, and the trial stands

<!-- END proof -->

### SC-SUB-057 — A converted trial is paid from its end, or from a later start named or agreed

🟢 💰 However late the application calls: the tenant went on using what it had. The application may
name a later start, up to the moment of the call, and gives the days before it away; a start before
the trial's end or still to come is refused.

Where the contract concluded begins later than that, nobody agreed to a price before it. The
conversion is refused until the contract begins, with the day, and paid from that day once it has. A
contract that took the place of one for the same plan moves nothing: that price was agreed before.
Where a contract ended since paid time would begin and none runs, nobody agreed to a price after it
either. The conversion is refused with the moment it ended, and the application converts from there
by naming it as the start.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-trial-that-ran-out-is-converted-by-the-application.test.js`
    - from when a converted trial is paid
        - ${what}, named by the application, ${holds ? 'holds' : 'is refused'}
        - two weeks late, it is paid ${what}, and its contract begins with it
        - a contract that begins later holds the conversion back until its first moment
        - a contract that begins later, converted ${when}, says from when it is paid
        - a contract that replaced one for the same plan since the trial ended defers nothing
        - a contract replaced since that was for another plan prices nothing before its successor
        - a contract replaced before it began agreed to nothing
        - a contract ${what} refuses the conversion, and nothing is written
        - beside a contract ${what}, a first one is written from the start of paid time
        - a second before the end of its contract is named as the start, it is refused all the same
        - a contract with a fixed end that still runs stays
        - a contract that ended before the one running now began holds nothing back

<!-- END proof -->

### SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it

🟢 💰 That is the plan the tenant moved to in its trial (`SC-SPEC-001`), or the one a change
scheduled for the trial's end names, and no other is charged. A contract that names this plan in this
rhythm, and the add-ons that run, stays as it was agreed, its discount with it. One that names
another plan is followed by one for the plan paid for. Where the contract replaced was never in
force, its successor takes the discount over, and takes no more off than what the discount is on
costs now: 20 agreed off a plan at 49 are 19 off a plan at 19, and the contract comes to nothing
rather than to less. Where the tenant has no contract, the first is written.

An add-on that runs on is in the contract and is charged from the start of paid time, in its own
rhythm. One cancelled for a later day is charged until that day, one that ended before paid time not
at all, and one the plan includes whole ends as paid time begins and is not charged.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-trial-that-ran-out-is-converted-by-the-application.test.js`
    - the first paid period of a converted trial
        - without a contract the first is written, and one month is charged
        - a promo code the offer took runs on under another plan, and is not taken a second time
    - the plan a converted trial is paid on
        - a contract from an offer stays as agreed, its discount with it
        - changed in the trial, it is the only one charged, under a successor of the contract
        - changed in the trial, it keeps the promotion the offer agreed, paid ${when}
        - moved to a plan at 19, its contract takes ${off} off for ${what}
        - a discount an application wrote itself takes no more than the plan either, and is charged
          so
        - a code redeemed beside a promotion agreed leaves the promotion the rest of the plan
        - a promotion on an add-on that went takes nothing off the plan, where ${what} names it
        - what was derived from a line of the contract it takes the place of › ${what} is
          ${isRepeated ? '' : 'not '}repeated
        - what was derived from a line of the contract it takes the place of › a price held on an
          add-on is charged, and comes off the add-on beside a plan that costs nothing
        - a yearly discount takes no more than the month its trial converts into
        - a contract in force since the sign-up is succeeded at the start of paid time
        - what a contract in force since the sign-up agreed to is taken off › ${what}: ${total}
        - a contract for another version of the plan is succeeded too
        - a contract whose plan line names no version stays
        - a smaller plan scheduled in the trial for ${what} is the only one charged
        - a scheduled change that names no version binds the one on sale
        - a scheduled change of rhythm keeps the version bound, and the new rhythm its own days of
          notice
    - the add-ons of a converted trial
        - one booked in the trial is in the first contract, and on the invoice of the plan
        - beside a contract with a discount, all three are on one invoice, and the discount runs on
        - one is priced beside the plan paid for, not beside the one the trial was on
        - a contract that names each of them stays, at the price it agreed whatever the catalogue
          asks
        - a monthly one beside a yearly plan is billed by the month
        - one booked after the trial ended is paid from its booking, not from before it
    - an add-on cancelled in the trial
        - ending ${when}, it is neither charged nor named
        - ending a second after paid time began, it is named and paid until then
        - a contract that named it leaves it out once it ends ${when}
        - for ten days into paid time, converted ${when}, it is charged for those ten days
    - an add-on the plan paid for includes whole
        - ends as paid time begins, without a refusal and without a charge
        - ends where the plan names its feature by the key it had before, and is charged where
          nothing was replaced
        - its line leaves a contract that stays for the plan
        - held by the plan and another add-on together, it ends, and the other stays
        - one that adds to a quota stays, and is charged
        - what ${what} ${ends.length &gt; 0 ? 'ends the add-on' : 'does not'}
        - one ${what} on the day it ended is paid for until then, by a trial converted late
        - booked after the trial ended, one the scheduled plan includes ${what}, never charged
        - one that ended by itself since has no end left to write, and is not charged either

<!-- END proof -->

### SC-SUB-032 — A subscriber may switch to the replacement early, at no more than they paid

🔵 _(Superseded on 2026-12-28 by `SC-SUB-059`.)_ 💰 Until the date, a subscription on a version being
retired may move to the named replacement at once, from the plan section. The switch keeps the
period and the term. Where the replacement costs more in the subscription's rhythm, the subscriber
goes on paying what they paid until the date they were told (`SC-PRIC-063`); where it costs the same
or less, its price applies from the next period. The switch opens after a trial, and not while a
change is scheduled, the subscription has ended, or either plan is held for a special contract — the
rule a version offer follows. The confirmation says what the switch costs until the date and after
it, and that cancelling without notice is no longer available once switched: that right rests on the
version being retired (`SC-CANC-023`). A page that named another version than the replacement is
refused with the retirement as it stands, and a switch whose contract cannot be written is put back
— whether or not the retired version is still on sale — and refused, so nothing has changed unless
putting it back fails as well, which the server log names.

_Source:_ #357

### SC-SUB-059 — A subscriber may switch to the replacement early, at no more than they paid

🟢 💰 Until the date, a subscription on a version being retired may move to the named replacement at
once, from the plan section. The switch keeps the period and the term. Where the replacement costs
more in the subscription's rhythm, the subscriber goes on paying what they paid until the date they
were told (`SC-PRIC-063`); where it costs the same or less, its price applies from the next period.
Where an add-on that runs on costs more beside the replacement, the early switch holds the
difference until the date the subscriber was told, as it does for the plan (`SC-PRIC-063`,
`SC-BUN-116`). The switch opens after a trial, and not while a change is scheduled, the subscription
has ended, or either plan is held for a special contract — the rule a version offer follows — nor,
where the replacement is another plan, while an add-on has a price held by its own early switch. The
confirmation says what the switch costs until the date and after it, and that cancelling without
notice is no longer available once switched: that right rests on the version being retired
(`SC-CANC-023`). A page that named another version than the replacement is refused with the
retirement as it stands, and the switch, the add-ons it ends and its contract are written together
or not at all (`SC-CHG-048`): where one of them cannot be written, the subscription stays on the
version it had.

_Source:_ #357, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-lets-a-subscriber-leave-without-notice.test.js`
    - the switch to the replacement, as the tenant asks for it
        - the usage says what it costs where it is open, and nothing where no retirement is pending
        - switches to the version the page named, for the tenant asking
        - is refused where retiring versions is off
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - the free switch before the date
        - moves at once, keeps the term, and holds the price until the date where the replacement
          costs more
        - asks for its contract before anything moves
        - holds the difference of the subscriber’s own rhythm
        - beside 49 a month, a replacement at ${monthlyNet} is held at ${held ?? 'nothing'}
        - is refused where no retirement waits for its date
        - is refused, with the retirement as it stands, where the page named another version
        - opens only after the trial
        - is refused while something is outstanding, as a version offer is
        - is refused while an add-on running today cannot run on the replacement’s plan
        - answers a subscription gone while it was being switched as the check does
        - names the add-on’s last day and the first without it in the installation’s zone
        - is refused as well where an add-on was told it continues on a version the plan cannot
          carry, naming that version
        - asks nothing of an add-on whose subscription ends by the date it continues from, and asks
          one that runs past it
        - names the day an add-on cancelled already ends, which cancelling again cannot move
        - goes through with the add-ons the replacement’s plan can carry
        - is refused as changed where ${why}
        - whose contract cannot be ${how} is refused, and nothing is charged or put back
        - is refused with the contract’s own reason before anything moves
        - is made as well where the installation keeps no contracts
        - is offered with its terms where it is open, and not otherwise
- `packages/nest/tests/a-retirements-early-switch-and-its-contract-are-one.test.js`
    - what the months cost once the switch and its contract are one
        - onto ${replacement}, ${what}
        - onto ${replacement}, with Signing booked in another tab: refused, and made when it is
          asked for again
        - a cheaper replacement costs its own price from the next month, with none held
        - a month that begins on 31 January is held, and the next one is not
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - switchToReplacement posts the version shown to /billing/retirement/switch, then reloads
- `packages/ui-vue-tenant/tests/component/a-retired-version-is-announced-beside-the-plan.test.ts`
    - the switch to the replacement, before the date
        - is offered where the subscription may take it, and not otherwise
        - says what it costs until the date and after it, and that cancelling without notice lapses
        - says a price that is not higher applies from the next period
        - switches to the version shown when confirmed, and says so
        - refused for what the replacement would cut, lists each reason under the refusal

<!-- END proof -->

### SC-SUB-033 — The operator sees how far each retirement has come

🟢 Beside each retired version, the administration counts the subscriptions the retirement reached:
moved — at their date, by a switch, or by a change of their own — waiting for their date, ended by
it, and overdue: past their date and still on the version, a move the platform could not make yet.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - how far a retirement has come
        - counts the subscriptions it reached as moved, waiting, overdue or ended
        - counts a subscription whose notice has reached nobody as not told, not as overdue
        - says why each notice not told yet waits, as the run that sends them would
- `packages/ui-vue/tests/an-operator-retires-a-version.test.js`
    - how a preview reads
        - how far a retirement has come says the states with subscriptions in them, overdue first
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - retiring a version in the plan cockpit
        - says how far the retirement has come, and marks a move overdue

<!-- END proof -->

### SC-SUB-034 — Where staying put costs something, a subscription is reminded once

🟢 💰 A subscription told of a retirement is reminded once, 14 days before the date it was told,
where staying put costs it something: the replacement is dearer in the rhythm it is billed in at that
date — or not sold in it — or takes a feature away or lowers a quota. A price that rises only in
another rhythm costs it nothing, and it is not reminded. The reminder goes through the same notice
port as the announcement, says again what the subscription was told and what a switch taken now
would cost, and is recorded with whom it went to and how. A run that did not happen on the day is
caught up by the next, until the date. It is not sent where the subscription has cancelled, has
ended, has switched, or leaves the version by the date through a change of its own. Beside each
retired version, the administration counts the subscriptions reminded.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-retirement-reminds-where-staying-costs.test.js`
    - whether staying put costs a subscription something
        - ${what}
    - when the reminder is due
        - at the start of the day 14 calendar days before the day of the date
        - in the installation's zone, ${what}
        - from that moment until the date, and not a millisecond either side
- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where retiring is wired, it also takes effect
        - the run that reminds subscriptions before their date is there
- `packages/nest/tests/a-retirement-reminds-once.test.js`
    - the one reminder of a retirement
        - reminds 14 days before the date, as it was told, with what a switch now would cost
        - reminds nothing before its day, and catches up a run that did not happen until the date
        - reminds once, however often the run comes
        - reminds nobody whose contract has ended since it was told: it is not moved
        - reminds where staying costs something in the rhythm billed at the date, and only there
        - reminds where a feature is taken away, whatever the price
        - leaves alone a subscription that cancelled, ended, switched or leaves the version by its
          date
        - reminds nobody whose notice has reached nobody: there is no date to remind of
        - reminds a trial, which cannot switch before it ends
        - a reminder the application could not send is sent by the next run
        - a reminder that cannot be put together fails for that subscription alone
        - runs across tenants: the reminder is sent inside the bypass
        - the quarter-hour run reminds after the notices and the moves, and pauses under maintenance
        - a step of the quarter-hour run that fails holds up none of the others
        - the operator sees how many were reminded: reminders that reached somebody
    - the day of the reminder
        - is counted in the installation’s zone: from midnight in Berlin, 14 days before the day of
          the date
- `packages/ui-vue/tests/an-operator-retires-a-version.test.js`
    - how a preview reads
        - how far a retirement has come says how many were reminded, last and beside the states
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - retiring a version in the plan cockpit
        - counts the subscriptions reminded beside the states, unmarked

<!-- END proof -->

### SC-SUB-035 — A retirement's date is a term end at least three months after its notice arrived

🔵 _(Superseded on 2026-11-01 by `SC-SUB-046`.)_ For each subscription, the first end of one of its
terms that lies at least three calendar months after its notice of the retirement reached an
administrator of the tenant — never inside a term the customer has paid for. A notice the
announcement sends at once counts from the announcement; one that could not be sent then counts from
the moment it is, and names the date counted from then. Terms are counted in the subscription's own
rhythm from the end of the period running now; a subscription in its trial counts them from the end
of the trial, and one with a change of rhythm scheduled counts them in the new rhythm from the day
it lands. The last day to cancel without notice is the last whole UTC day before the date, since a
term ends at the moment it was booked.

_Source:_ #357

### SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day

🟢 💰 For each subscription, the first end of one of its terms that lies at least three calendar
months after its notice of the retirement reached an administrator of the tenant — never inside a
term the customer has paid for. A notice the announcement sends at once counts from the
announcement; one that could not be sent then counts from the moment it is, and names the date
counted from then. Terms are counted in the subscription's own rhythm from the end of the period
running now; a subscription in its trial counts them from the end of the trial, and one with a
change of rhythm scheduled counts them in the new rhythm from the day it lands. The last day to
cancel without notice is the last whole day before the date in the installation's zone
(`config/saas.yaml#timeZone`, UTC where the file names none), since a term ends at the moment it was
booked — the day a subscriber in that zone reads as the day before, wherever the moment falls in
UTC. A notice keeps the day it named.

_Source:_ #336

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-month-later-is-the-same-time-of-day-in-the-zone.test.js`
    - calendar months on the day of the month the zone shows
        - half past midnight on 1 March in Berlin is three months on 1 June, not 28 May
        - end on the last day of a month that has no such day
        - keep the time of day across both changes of daylight saving time
        - twelve months back land on the same day, or the last day of February
        - twelve months back keep the time of day in a year whose clocks changed a day later
        - in UTC are the moments the arithmetic on UTC fields gives, to the millisecond
        - are refused without a zone, and for part of a month
- `packages/nest/tests/a-retirement-takes-effect-at-a-term-end.test.js`
    - the effective date of a retirement
        - monthly, periods starting on the 1st: the first period end from 15 June on — 1 July
        - a term that ends at the time of day it was booked leaves the whole day before as the last
        - yearly, the term ending on 31 December: 1 January
        - yearly, the term ending on 31 March, less than three months away: a year later
        - a term ending exactly three months after the announcement is the effective date
        - and one a millisecond earlier is not
        - periods anchored on the 31st land on the last day of a shorter month
        - a subscription without a period end counts its terms from its start
    - the last day to cancel without notice
        - is the whole day before the effective day in the installation’s zone, ahead of UTC
        - and behind it
    - a subscription in its trial
        - counts its terms from the end of the trial
        - takes effect at the end of the trial where that is far enough away
    - a subscription with a change of rhythm scheduled
        - counts its terms in the new rhythm from the day it lands, never inside the yearly term
        - keeps the old rhythm where the change lands after the effective date
        - is billed in the new rhythm where the change lands on the effective date
    - the lead before a retirement takes effect
        - counts three months from the day the notice arrived in the installation’s zone
- `packages/nest/tests/a-window-yet-to-open-is-counted-in-the-installations-zone.test.js`
    - a retirement in Berlin counted past the window running now
        - after a change of rhythm scheduled on a row with no zone, in Berlin from the day it lands
        - after the same change on a row that records another zone
        - after a trial, from the day the first paid window opens in Berlin
        - for an add-on billed with the plan, at the plan’s term end in Berlin
        - for an add-on billed with the plan, after a change to another plan in the same rhythm
        - for an add-on in its own rhythm, at its period end in Berlin once the plan’s new window
          runs
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the preview of a retirement
        - names the last day to cancel in the installation’s zone
    - the add-ons that cost another amount beside the replacement
        - name that day in the installation’s zone
    - the run that sends what an announcement could not
        - a notice sent late names the date counted from its sending, and the day before it
        - a notice sent late names the day before its date in the installation’s zone
        - a notice sent after the ones before it counts from its own sending, not from the start of
          the run
        - a notice sent a minute late keeps the date it was announced with

<!-- END proof -->

### SC-SUB-036 — A retirement waits for its notice to reach the subscriber

🔵 _(Superseded on 2026-10-03 by `SC-SUB-038`.)_ Until its notice has reached at least one
administrator of the tenant, a retirement changes nothing for the subscription: no move, no
reminder, no switch offered and nothing shown beside its plan, and its periods are charged from the
version it is on. A notice the application could not send, or sent to nobody, is tried again by
every run until somebody is told; one whose subscription has left the version, or that the
retirement no longer reaches, is not sent. A replacement cannot be terminated while a notice onto it
has not reached its subscriber. Beside each retired version, the administration counts the
subscriptions not told yet.

_Source:_ #357

### SC-SUB-037 — A retirement cannot move a subscription onto a plan its add-ons cannot run on

🟢 💰 The announcement is refused while a subscription it reaches still holds, at its date, an
add-on that cannot run beside the replacement, on its plan and in the rhythm billed then. The
preview counts those subscriptions, so the operator can name a replacement that fits.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the preview of a retirement
        - a replacement on another plan, and the add-ons the subscriptions hold › is refused where
          an add-on still booked at the date cannot run on its plan
        - a replacement on another plan, and the add-ons the subscriptions hold › and the
          announcement refuses it as well
        - a replacement on another plan, and the add-ons the subscriptions hold › takes no notice of
          an add-on the plan can carry
        - a replacement on another plan, and the add-ons the subscriptions hold › a notice that
          waited is not sent while its plan cannot carry what is held by then
        - a replacement on another plan, and the add-ons the subscriptions hold › but is sent where
          the subscription ends by the date the add-on continues from
        - a replacement on another plan, and the add-ons the subscriptions hold › asks too about the
          version an add-on was told it continues on
        - a replacement on another plan, and the add-ons the subscriptions hold › but not where the
          subscription ends by the date the add-on continues from
        - a replacement on another plan, and the add-ons the subscriptions hold › nor of a booking
          that has ended on the date itself
        - a replacement on another plan, and the add-ons the subscriptions hold › but of one that
          ends a day after it
        - a replacement on another plan, and the add-ons the subscriptions hold › a replacement on
          the same plan carries what that plan carries
        - a replacement on another plan, and the add-ons the subscriptions hold › asks in the rhythm
          billed at the date, where a switch of rhythm lands before it

<!-- END proof -->

### SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told

🟢 💰 Until its notice has reached at least one administrator of the tenant, a retirement changes
nothing for the subscription: no move, no reminder, no switch offered and nothing shown beside its
plan, and its periods are charged from the version it is on. A notice the application could not
send, or sent to nobody, is tried again by every run until somebody is told; one whose subscription
has left the version, or that the retirement no longer reaches, is not sent. Where this stops: while
the subscription was told of another retirement — of a plan version or of an add-on version — within
the last twelve months, or while the replacement's plan could not carry the add-ons it holds at the
date (`SC-SUB-037`), the notice is not sent but waits, and its date counts from when it goes out
(`SC-BUN-041`). A replacement cannot be terminated while a notice onto it has not reached its
subscriber. Beside each retired version, the administration counts the subscriptions not told yet.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retired-version-is-charged-to-its-date.test.js`
    - a retirement whose notice has reached nobody
        - charges nothing differently: the version the subscription is on prices its periods
- `packages/nest/tests/a-retirement-reminds-once.test.js`
    - the one reminder of a retirement
        - reminds nobody whose notice has reached nobody: there is no date to remind of
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - the move at the date
        - moves nothing whose notice has reached nobody, however late it is
    - ending a version subscriptions still move onto
        - is refused while a notice onto it has reached nobody, whatever end is asked for
    - how far a retirement has come
        - counts a subscription whose notice has reached nobody as not told, not as overdue
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the preview of a retirement
        - a replacement on another plan, and the add-ons the subscriptions hold › a notice that
          waited is not sent while its plan cannot carry what is held by then
    - a subscription is reached at most once in twelve months
        - a waiting notice goes out only twelve months after the subscription was told of another
    - the run that sends what an announcement could not
        - a notice answered too late with nobody to tell is tried again, not recorded as told
        - a notice the application tells nobody of is tried again until somebody is told
        - says once a day, not on every run, that a notice still reaches nobody
        - tells nobody who has left the version, and still tells the others
        - tells nobody whom the retirement no longer reaches, and still tells the others
    - the retirement that reaches a subscription
        - is none while its notice has reached nobody, and the notice once it has
    - the retirements a subscription was told of
        - are none while the notice has reached nobody
- `packages/ui-vue/tests/an-operator-retires-a-version.test.js`
    - how a preview reads
        - how far a retirement has come puts the subscriptions not told after the overdue ones,
          asking for a look
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - retiring a version in the plan cockpit
        - marks the subscriptions not told yet for a look

<!-- END proof -->

### SC-SUB-039 — The operator sees why a retirement's notice still waits

🟢 Beside each retired plan version, the administration says of the subscriptions not told yet why
their notice waits: the retirement no longer reaches them, the replacement's plan could not carry
the add-ons they hold at the date, they were told of another retirement within the last twelve
months, or nothing holds it back and nobody has been reached yet. Each is counted once, by the first
of these that holds it back, and the run that sends the notices asks the same questions in the same
order.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - how far a retirement has come
        - says why each notice not told yet waits, as the run that sends them would
- `packages/ui-vue/tests/an-operator-retires-a-version.test.js`
    - how a preview reads
        - says why those not told yet wait, in the order the run asks, and nothing a server did not
          count
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - retiring a version in the plan cockpit
        - says beside them why they wait, quieter than the count

<!-- END proof -->

### SC-SUB-040 — A newer version is offered, leaving a retirement's replacement to the early switch

🟢 💰 A subscriber whose plan has a newer version than the one they are bound to can read it as an
offer: both versions side by side — features, quotas and the price in each rhythm — with the kind of
offer and when a switch taken now would take effect. The kind is decided by a rule against the
version bound, not against the candidate's predecessor and not by a flag set at publish: a feature
missing or a quota lower takes something away, whatever the price, and a switch would take effect at
the end of the running term; otherwise a price higher in any rhythm is more for more, taking effect
at once; otherwise it is an improvement, taking effect at once. The version offered is the one a
booking made now would bind, by its validity window, and only when it is newer than the version
bound; it is offered only where the subscription could take it — not ended, not on a plan kept for a
special contract, sold in its rhythm, and with no change of plan or rhythm still to land, since the
offer is judged against what the subscriber will have. Beside a retirement told for the version
bound (`SC-SUB-030`), the way to the replacement is the early switch, at no more than the subscriber
paid (`SC-SUB-059`): the replacement itself is not offered, and neither is a version that takes
something away, which would be scheduled into the retirement's way; a newer version that applies at
once stands beside the notice. In a trial, the replacement waits for the trial to end, as the early
switch does. Every user of the tenant can read the offer.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/active-plan-version-query.test.js`
    - isVersionActiveAt — the same window, for a row already read
        - validFrom is inclusive to the millisecond
        - validUntil is inclusive of its whole day
        - endsAt is exclusive: a version ended at the moment takes nothing
        - a superseded version takes bookings only within a last day it carries
        - an absent date does not close the window, and dates may come as strings
        - agrees with the WHERE clause on every combination around the boundaries
- `packages/core/tests/version-offer.test.js`
    - the worked examples of the operator's decision
        - 49 €, 5 users, 150 vehicles is an improvement
        - 59 €, 8 users, 200 vehicles is more for more
        - 45 €, 3 users, 200 vehicles takes something away, although it is cheaper
        - the same monthly price but a dearer yearly one is more for more
        - one feature less takes something away, everything else equal
    - prices
        - equal in both rhythms, written differently, is no change
        - lower in one rhythm and equal in the other is an improvement
        - a cent more in one rhythm is more for more
        - a rhythm the candidate no longer sells counts against it
        - a rhythm the candidate sells and the bound version did not is an improvement
        - dearer and a feature less takes something away: what is missing decides
    - quotas
        - equal is no change
        - one more is an improvement
        - one less takes something away
        - unlimited instead of a number is an improvement
        - a number instead of unlimited takes something away
        - a quota the candidate no longer carries takes something away
    - features
        - the same set in another order is no change
        - one more is an improvement
        - one swapped for another takes something away
    - an offer states every difference, bound to candidate
- `packages/nest/tests/a-newer-version-is-offered.test.js`
    - an offer
        - shows both versions side by side, prices as numbers per rhythm
        - that improves takes effect at once
        - that costs more for more takes effect at once
        - that takes something away takes effect at the end of the running term
        - names the days around when it takes effect, in the installation’s zone
        - that takes something away waits for a minimum term that outlasts the period
        - that takes something away from a trial waits for its end
        - is made to a subscription whose cancellation has not landed yet
    - the version offered is the one a booking made now would bind
        - by its validity window, not the newest published
        - and nothing where the window finds nothing on sale
        - and nothing where the subscription is bound to a newer one than that
    - no offer
        - while the subscription is on the newest version
        - where the newer version changes nothing compared
        - for a version that does not take bookings yet
        - for a version that has ended
        - for a version not sold in the subscription's rhythm
        - for a version not marketed
        - while a change to another plan is scheduled
        - while a change of rhythm is scheduled
        - once the cancellation has landed
        - on a plan kept for a special contract, either way round
        - where the version bound cannot be read as a version of the plan
        - where the version on sale read is of another plan
        - without a repository that reads versions
        - where the subscription is bound to no version
    - a tenant without a subscription is told so
    - GET billing/version-offer
        - reads the offer of the caller's own tenant, whatever the request names
        - refuses a request that carries no tenant
        - is open to every user of the tenant, not only its administrator
    - beside a retirement told for the version bound
        - the replacement is left to the early switch
        - nothing that takes something away is offered
        - a newer version that applies at once stands beside the notice
        - in a trial, the replacement waits for the trial to end, as the early switch does
        - a subscription cancelled to end before the date is left to the early switch too, which
          stays open to it
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - the version offer is read under the same prefix and answered as the offer itself
- `packages/ui-vue-tenant/tests/component/a-newer-version-is-offered-beside-the-plan.test.ts`
    - the offer beside the plan
        - is not there where nothing is offered
        - shows both versions side by side, with what is added and when a switch takes effect
        - says a rhythm the new version is not sold in, and an unlimited quota
        - says what one that takes something away removes, and the date it would take effect
        - says so where the offer could not be read, rather than showing nothing
        - is not shown on a subscription that has ended

<!-- END proof -->

### SC-SUB-041 — The operator corrects a subscriber's identity and business status, with a reason

🔵 _(Superseded on 2026-10-25 by `SC-SUB-045`.)_ 💰 On the tenant's page the operator corrects the
legal name, the VAT identification number and the tax number of the same legal entity, and whether
it acts as a business. Each change needs a written reason and the operator's second factor, and is
recorded with the values it replaced, the reason and who made it; a running contract keeps the copy
it was concluded with, and the next contract names the corrected party (`SC-SUB-017`). Another legal
entity taking over is refused rather than recorded as an edit, and a change of the business status
that moves nothing records nothing. This is the operator's half of `SC-SUB-017` and the correction
named in `SC-ADM-020`; the invoices that carry the corrected identity come with the invoices.

_Source:_ #331 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-SUB-042 — The operator withdraws a feature from everybody who holds it, and tells them at once

🟢 💰 The operator names the feature, the reason the subscribers read, the date — now or later, never
before the announcement — and a net reduction per plan and per add-on in each rhythm, at most the
lowest price it reduces. The preview lists every subscription it reaches with the lines that grant
the feature, and the ones it does not reach because they end before the date. Announcing needs the
second factor, is refused where the subscriptions it reaches are no longer the ones shown, tells
each of them at once and is audited; a notice that cannot be sent now is sent by the next run. A
feature has one withdrawal not lifted at a time. Lifting it from a date grants the feature again
from then, ends the reduction and the right to end at once, and tells every subscription still
running. The tenant reads the withdrawal beside its plan. It is offered only where every
subscription it reaches can be found — the application's subscription store lists by plan version
and by id, its booking store by add-on version — and not offered elsewhere. A subscription without a
contract in force that holds the feature only through its special terms is not found.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-feature-withdrawal-is-offered-where-it-is-wired.test.js`
    - a feature withdrawal, in the composed module
        - is offered where the installation keeps withdrawals and can find everybody
- `packages/nest/tests/an-operator-withdraws-a-feature.test.js`
    - the preview of a withdrawal
        - refuses a feature the catalogue does not know, before anything is read
        - refuses a date before now, and takes now and a date ahead
        - reaches a subscription on a plan version that grants the feature, with its line
        - reaches through an old key a replaces chain carries to the feature
        - does not count a draft that grants the feature
        - reaches each booking of an add-on version that grants it, in its rhythm and price
        - leaves out a booking that ends by the date, and skips a subscription that does
        - reads the plan line from the contract in force, which is what is granted
        - reaches special terms a contract in force records where no line grants the feature
        - names each plan and add-on in a rhythm it reaches, with how many and the lowest price
        - is blocked while a withdrawal of the feature is not lifted, or lifted only after the date
        - names the day an earlier withdrawal is lifted from as the installation’s day
    - where withdrawing a feature is offered
        - only where everybody a withdrawal reaches can be found
        - and is refused by the routes elsewhere, before anything is read
    - announcing a withdrawal
        - records it, then a notice for each subscription with the mark that they were told, then
          tells each
        - reaches a subscription that changed onto the feature while it was being announced
        - leaves who it reaches to the next run where recording them fails, which tells them
        - tells them once, where the run and the announcement tell them at the same moment
        - reaches nobody through a second telling that read it before the first was done
        - reports what was told where a run told them before the announcement could
        - stands, audited, where reading who it reaches fails once it is recorded, and the run tells
          them
        - leaves the run sending what is recorded where telling a withdrawal fails
        - stands, audited, where reading it back after telling fails
        - leaves the run sending what is recorded where the withdrawals cannot be read
        - writes the reductions into the contract of each subscription with a line reduced
        - stands where writing a contract fails, which the journal does before it charges
        - tells a line no reduction was named for that none applies
        - refuses what is blocked, and keeps nothing
        - refuses a reduction for nothing it reaches, one named twice, or one above the lowest price
        - names the lowest price a reduction exceeds as an amount of the installation’s currency
        - takes a reduction of the whole lowest price
        - refuses when the subscriptions it reaches are not the ones shown
        - lands once where another announcement got there first, and keeps nothing of its own
        - leaves a notice it could not send for the next run
    - lifting a withdrawal
        - records the date, tells every subscription it reached that still runs
        - tells a withdrawal nobody was told of yet before it tells them it is lifted
        - refuses to lift a withdrawal nobody could be told of yet, and lifts nothing
        - tells a lift only to whom the withdrawal itself reached, and the rest after it
        - from now where no date is given; never from a date already past
        - refuses an unknown withdrawal, and one lifted already, naming its date
        - names the day it was lifted from as the installation’s day, and says it is a day
        - lifted meanwhile by another operator, keeps what they recorded
    - the list of withdrawals
        - says how many it reached, how many were told, and how many ended at once
- `packages/ui-vue/tests/a-tenant-is-told-of-a-withdrawn-feature.test.js`
    - reading the withdrawals
        - a tenant whose subscription was told sees them
        - a 404 hides everything without an error: the installation does not withdraw features
        - any other failure is an error to say, not an empty list
        - a list of something else is an error, not withdrawals to draw
        - an answer that is not a list is an error, not "nothing withdrawn"
- `packages/ui-vue/tests/component/feature-withdrawals-page.test.ts`
    - FeatureWithdrawalsPage
        - with nothing withdrawn, it says what a withdrawal does and offers one
        - a withdrawal shows its reason, where it stands and how far it has come; only an unlifted
          one can be lifted
        - a resource of the application’s own that answers another shape does not take the page down
    - lifting in the dialog
        - a date left empty lifts at once
    - withdrawing in the dialog
        - says whom it reaches, who holds it only by special terms, and who ends before
        - asks a reduction per plan in its rhythm, and says which amount it cannot send
        - writes the lowest price in the currency the installation sells in
        - a blocker is said in the operator’s words, with its date as they read one, and refuses the
          button
- `packages/ui-vue/tests/use-feature-withdrawals.test.js`
    - the list of withdrawals, and lifting one
        - reads every withdrawal when the page opens
        - lifts from the date chosen behind the second factor, naming the feature, and reads the
          list again
        - a cancelled code lifts nothing and says nothing was written
        - a refusal reaches the dialog, which keeps the form and shows why
    - announcing a withdrawal
        - offers every feature the catalogue still has
        - reads the preview at once where no date is chosen, and from the date where one is
        - asks for at once again when the date is cleared
        - asks nothing for a date it cannot read, rather than taking it for at once
        - keeps the answer to the latest question, not the one that arrives last
        - a preview that fails says why and shows none
        - is offered once a reason is given, and not while anything refuses it
        - announces at once, with the reason, the reductions and the subscriptions shown
        - announces from the date chosen, as an instant
        - a cancelled code announces nothing, and says nothing was written
        - a preview that changed meanwhile replaces the one shown, and says so
        - a refusal reaches the dialog, which keeps the form and shows why
- `packages/ui-vue-tenant/tests/component/a-withdrawn-feature-is-told-beside-the-plan.test.ts`
    - a withdrawn feature, beside the plan
        - says why, from when, and what each line is reduced by
        - says from when a line a scheduled change brings is reduced, beside the line held
        - is not shown where the installation does not withdraw features
        - says it could not read them where the route answers something else, and keeps the page
        - is not shown where nothing is withdrawn
        - says from when it will be missing, when it returns, and what a change or special terms
          mean

<!-- END proof -->

### SC-SUB-043 — A withdrawal reaches the line a change scheduled before it brings a subscription to

🟢 💰 A subscription is reached where a change scheduled before the announcement — of plan, rhythm
or plan version, or of a booking's add-on version — brings it to a line that grants the feature,
whether the change lands before the date or after it. The preview lists that line beside the one it
holds, the operator names a reduction for it as for any line, and the reduction applies to whichever
of the two runs. A subscription scheduled away from the feature is still told, because the change
can be taken back before it lands. A change scheduled after the announcement is concluded knowing
(`SC-CAT-018`) and reaches nothing.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-reduction-is-written-into-the-contract.test.js`
    - the reductions of a withdrawal
        - reduce the line a change scheduled before the announcement brings, once its contract is
          written
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - what the tenant sees of a withdrawal
        - says when a line a scheduled change brings begins, and reduces it once it runs
        - reduces the line held until the change, and the line it brings from then
        - says when the scheduled move of a booking brings the version that grants the feature
    - the days a tenant is shown of a withdrawal
        - name the days of when a scheduled change brings a line, in that zone
- `packages/nest/tests/an-operator-withdraws-a-feature.test.js`
    - the preview of a withdrawal, where a change is scheduled
        - reaches a subscription the change brings onto a version that grants the feature, with that
          line
        - reaches the plan in the rhythm the change brings it to, beside the one it holds
        - still tells a subscription the change takes away from the feature, with the line it holds
        - takes the newest version of another plan where the change names none
        - takes the lower price where a version change keeps plan and rhythm
        - takes the lower price of a booking whose move keeps the feature
        - reaches a booking the move brings onto an add-on version that grants the feature
- `packages/ui-vue-tenant/tests/component/a-withdrawn-feature-is-told-beside-the-plan.test.ts`
    - a withdrawn feature, beside the plan
        - says from when a line a scheduled change brings is reduced, beside the line held
    - ending at once while a feature is withdrawn
        - keeps each plan line its own when the list is read again after an end

<!-- END proof -->

### SC-SUB-044 — Who a withdrawal reaches is read once it is recorded

🟢 💰 Announcing a withdrawal records it first, and from then on it is shown wherever a plan or an
add-on is (`SC-CAT-018`). Only then are the subscriptions it reaches read, and their notices are
recorded together with the mark that they were told. A change, a booking or a sign-up concluded
while the withdrawal was being announced is therefore reached. Where recording them fails, or the
announcement stops between the two steps, the quarter-hourly run tells them, reading the reach as it
then stands: a subscription that left the feature in between is not reached, and one concluded in
between — with the withdrawal shown — is. Each subscription is told once, however many tell it at
the same moment. A withdrawal is lifted only once the subscriptions it reaches were told of it, and
nobody is told of a lift before the withdrawal itself reached them.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-made-while-a-withdrawal-is-announced-is-reduced.test.js`
    - a due change made while a withdrawal is announced
        - to Standard, after the read of ${read}, ${order}: Standard is reduced by 4, 252.52 in all
        - to Business, after the read of ${read}, ${order}: Business is reduced by 9, 334.16 in all
        - and made only after the announcement: both plans are told of, 252.52 in all
        - from a plan without the feature onto Business, after the read of ${read}: 314.16 in all
        - from Business onto a plan without the feature, after the read of ${read}: nothing is taken
          off, 204 in all
- `packages/nest/tests/an-operator-withdraws-a-feature.test.js`
    - announcing a withdrawal
        - reaches a subscription that changed onto the feature while it was being announced
        - leaves who it reaches to the next run where recording them fails, which tells them
        - tells them once, where the run and the announcement tell them at the same moment
        - reaches nobody through a second telling that read it before the first was done
        - reports what was told where a run told them before the announcement could
        - stands, audited, where reading who it reaches fails once it is recorded, and the run tells
          them
        - leaves the run sending what is recorded where telling a withdrawal fails
        - stands, audited, where reading it back after telling fails
        - leaves the run sending what is recorded where the withdrawals cannot be read
    - lifting a withdrawal
        - tells a withdrawal nobody was told of yet before it tells them it is lifted
        - refuses to lift a withdrawal nobody could be told of yet, and lifts nothing
        - tells a lift only to whom the withdrawal itself reached, and the rest after it

<!-- END proof -->

### SC-SUB-045 — The operator corrects a subscriber's identity and business status in its record

🟢 💰 In the subscriber's record the operator corrects the legal name, the VAT identification number
and the tax number of the same legal entity, and whether it acts as a business. Each change needs a
written reason and the operator's second factor, and is recorded with the values it replaced, the
reason and who made it; a running contract keeps the copy it was concluded with, and the next
contract names the corrected party (`SC-SUB-017`). Another legal entity taking over is refused
rather than recorded as an edit, and a change of the business status that moves nothing records
nothing. This is the operator's half of `SC-SUB-017` and the correction named in `SC-ADM-020`; the
invoices that carry the corrected identity come with the invoices.

_Source:_ #331 · #335 (decided 2026-10-25) · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-corrects-a-subscriber-in-the-administration.test.js`
    - the operator corrects a subscriber's legal identity
        - the corrected values are what the subscriber now shows, recorded with who and why, and
          audited
        - a VAT number it gives is checked right after, and a valid answer releases the next
          contract
        - a number the service found ${answered} is kept, and so is the hold on the next contract
        - a check that fails after the correction leaves the correction audited, not unrecorded
        - declared as another legal entity taking over, it is refused, nothing changes and nothing
          is audited
        - that changes nothing is refused as such
        - where no tax adapter decides, a VAT number is corrected and not checked
    - the operator changes whether a subscriber acts as a business
        - with a reason it is recorded, answered as it now stands, and audited
        - to the status it has, nothing is recorded and nothing audited
        - without a reason it is refused
- `packages/ui-vue/tests/component/a-correction-sends-only-what-changed.test.ts`
    - the identity correction the form describes
        - is none for %s
        - sends %s
    - the change of business status the form describes
        - is none for %s
        - sends %s, the reason trimmed
- `packages/ui-vue/tests/component/an-operator-corrects-the-subscriber.test.ts`
    - the operator corrects the subscriber in its record
        - offers the corrections, and a check where a tax adapter decides and a number is held
        - offers no check where no tax adapter names a service
        - without the capability, nothing is offered and no history is shown
        - a correction is sent only once something changed and a reason is given, with the second
          factor
        - each field of the identity stops where the platform would refuse it
        - stepping back from the second factor sends nothing and keeps the form
        - moving to another subscriber closes an open dialog and shows nothing of the first one
          while the next one is read
        - the next subscriber read and its history not yet: none of the first one's history is shown
        - a "${label}" dialog left open does not open again for the next subscriber once it is read
        - while the subscriber is read again after a correction, its actions wait for it
        - a check is asked without the second factor
        - the history lists each correction and check with what it changed, why and by whom
    - the subscriber section on its own
        - closes a "${label}" dialog once ${next ? 'another subscriber' : 'none'} is shown
- `packages/ui-vue/tests/subscriber-record-resource.test.js`
    - the subscriber's corrections
        - a correction is declared one of the same legal entity, and carries the second factor
        - a change of business status carries the second factor
        - a check sends nothing but the request, and no second factor
        - the history is read as its entries
- `packages/ui-vue/tests/use-subscriber-corrections.test.js`
    - useSubscriberCorrections
        - where the manifest announces the corrections, the history is read for the subscriber
        - with ${label}, nothing is offered and nothing is read
        - a check is offered only where a tax adapter decides
        - a correction goes out with the second factor, is announced, and the subscriber and its
          history are read again
        - after a correction, the service's answer — ${found} — is announced as such, the correction
          beneath it
        - stepping back from the second factor writes nothing, announces nothing and answers null
        - a correction the server refuses rejects, so the dialog keeps the form and shows why
        - ${what} goes to the subscriber it was confirmed on, though the page moved on during the
          second factor
        - a correction stands though its announcement throws: answered, read again, the throw raised
          apart
        - a failed check whose announcement throws still settles: nothing read again, the throw
          raised apart
        - a change of business status goes out with the second factor and is announced
        - a check needs no second factor, announces what the service found, and reads again
        - a check that fails is reported, and nothing is read again

<!-- END proof -->
