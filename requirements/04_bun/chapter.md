---
title: Add-on bundles
---

An add-on is bought on top of a plan and lives and dies with it. Nearly everything here follows
from that one sentence: the rhythm it may be billed in, when its periods end, what happens when
the plan ends, and why no money ever comes back. The chapter also says what a tenant has to be
told before they buy, because several of these rules are only fair if they are read first.

### SC-BUN-001 — An add-on is bought on top of a plan, never instead of one

🟢 A tenant cannot use an add-on without a plan, so the plan is what an add-on hangs off.

_Source:_ #222

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - a tenant books a bundle
        - on a running plan it gets a window on the plan’s day
        - during a trial it is booked, and waits for a window rather than inventing one
        - a plan that has no price for it refuses the booking outright
        - …while a plan the override does not touch books it happily

<!-- END proof -->

### SC-BUN-002 — An add-on's periods end on the day the plan's do

🟢 The alignment is made when the add-on is booked rather than repaired when the plan ends, because
a period that has to be trimmed is one somebody was committed to more of than they received — and
then owed the difference.

_Source:_ #222 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - a monthly bundle on a yearly plan ending on the 31st
        - bills the first, short period to the end of February
        - and every month after it to the plan day, landing with the plan
    - a monthly bundle on a yearly plan ending on the 17th
        - runs its first period past the month end, to the plan day
        - and lands on the plan with every month between
    - a bundle booked on the plan day itself
        - gets a whole period rather than an empty one
        - while the day before it gets the short one it is entitled to
    - a plan whose periods do not end at midnight
        - a booking earlier that day still meets the boundary that day
        - a booking after it takes the next month, at the same time of day
        - and every period after it keeps that time
        - the pro-rata denominator keeps it too, so a cycle is a whole cycle
    - a yearly bundle
        - meets the plan on its own boundary, month and day together
        - and takes the following year when booked after that boundary
    - a plan whose anchor is not stored
        - falls back to the day its period ends on
    - rolling a booking on, period after period
        - a period that is over opens the next one, on the anchor
        - a period still running is left alone
        - a booking billed with the plan is left alone
        - a booking made before its plan had a period gets one once the plan does
        - a first window opened late is the period that runs, not one over months ago
        - a first window opened promptly is the short one it should be
        - a booking still waiting keeps waiting while the plan has no period either
        - a first window is capped by the plan’s end like any other
        - a window that would end at or before it starts is not opened at all
        - every window it does hand back ends after it starts
        - a job that missed months catches up in one go
        - catching up keeps the anchor rather than losing it to a short month
        - a declared cancellation caps the window it opens
        - a declared cancellation already passed opens nothing at all
        - whichever ends first wins — the plan or the booking
        - a first window is capped by a declared cancellation too
        - a cancelled booking is not given a first window either
        - a landed cancellation of the booking stops it; a declared one does not
        - a plan that has ended takes the booking with it, without a cancellation
        - an end that is over while the window of the booking stands before it › ${whose}: the last
          period, cut at the end, and once
        - an end that is over while the window of the booking stands before it › ${what}: the
          booking stays
        - a plan ending inside the new period cuts it back rather than outliving it
        - a plan ending exactly on the boundary gives the booking that period
        - a booking with no rhythm of its own follows the plan’s
        - a monthly booking beside a yearly plan keeps its own month
    - one answer for the plan’s billing day
        - a stored anchor is the answer
        - without one, the day that opened the window — never the clamped day that closed it
        - without one, a window that opened on a clamped day has the day it closes on
        - without a window either, the day the subscription started
        - with nothing at all it says so, rather than inventing a day
        - a value that cannot be a day of a month is treated as absent
        - the preview and the booking reach the same day for the same subscription
- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - an add-on whose first renewal comes late
        - stored without a window beside a yearly plan: each month from the start of the paid year
        - stored without a window, the plan’s boundaries moved from half past two to three by the
          clocks: no period of minutes
        - booked inside a month: its share of that month, then whole months
- `packages/nest/tests/an-add-on-meets-the-boundary-its-plan-has.test.js`
    - an add-on counted from where its plan’s period began
        - ${name}, with the period’s start and without it
        - a period ending at two in the afternoon is met at two in the afternoon
        - a booking a minute before the plan’s period began ends where that period begins
        - however the plan’s day is stored, never past the end of the plan’s period
        - a booking after the plan’s period ended takes the next month
- `packages/nest/tests/an-add-on-pays-each-day-once.test.js`
    - an add-on by the month whose plan moves to another day
        - ${what}: ${next}, then whole months
    - the next end of an add-on’s period, whatever day the one before it ended on
        - ${cycle.toLowerCase()} in ${timeZone}: the plan’s next day, never later than a whole cycle

<!-- END proof -->

### SC-BUN-003 — The first period of a booking is short, and charged for exactly that stretch

🟢 💰 It runs from the booking to the next occurrence of the plan's billing day and is charged pro
rata. The fraction is taken against a whole cycle of the add-on's own rhythm, so a monthly add-on on
a yearly plan is not charged a fraction of a year at a monthly price.

_Source:_ #222

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - a bundle booked on the plan day itself
        - gets a whole period rather than an empty one
        - while the day before it gets the short one it is entitled to
    - booked anywhere inside a plan period
        - on the first day it runs the whole way to the plan’s next day
        - in the middle it runs to the same day
        - on the last day it still gets a period rather than none
        - a day past the boundary belongs to the next period, not a zero-length one
    - booking one, through the service that writes it
        - a monthly bundle on a yearly plan is stored with the short first period
        - and defaults to the rhythm of the plan when the tenant does not choose
        - while a yearly bundle on a monthly plan is refused outright
        - and a monthly bundle on a monthly plan is not
    - what the short first period costs
        - the cycle it is charged against ends where the first period does
        - a yearly bundle is charged against a year, not a month
        - the anchor survives being walked backwards, the same as forwards
        - stepping back from January lands in December of the year before
        - a leap day retreats to the 28th, and forwards again to the 29th
        - the start it gives back is the boundary that leads to that end
- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - an add-on whose first renewal comes late
        - booked inside a month: its share of that month, then whole months
- `packages/nest/tests/a-late-run-writes-what-a-daily-run-wrote.test.js`
    - an end declared before the renewal job stood still, taking effect while it does
        - of an add-on a few days after a boundary, the run two days late: its share of the month
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - an add-on is charged its short first period, then whole ones
        - the first period for exactly that stretch of a whole month, the next in full
        - an add-on no contract names yet is not charged, and is once one does
        - one cancelled to end ${name}
        - a cancelled add-on is not charged from its effective date on
- `packages/nest/tests/an-upgrade-before-the-renewal-costs-what-was-shown.test.js`
    - an add-on booked once the period of its plan is over
        - ${when}: ${order}
- `packages/nest/tests/tenant-subscription-bundles-refreeze.test.js`
    - an add-on booking brings the account up to date
        - after the contract takes the booking in
        - a journal that fails does not undo the booking
        - a cancellation charges nothing new

<!-- END proof -->

### SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once

🔵 _(Superseded on 2026-12-27 by `SC-BUN-104`.)_ 💰 A tenant pays 15 a month for DMS, paid to 1
December, and on 16 November moves its plan to yearly billing, which bills it on the 16th from then
on. DMS runs to 1 December as paid. The period after it is short: to 16 December, the plan's new
day, at 7.50, which is 15 of its 30 days. Whole months follow from there. The tenant pays no day
twice, no month's price covers more than a month, and the add-on ends its periods on the plan's days
again (`SC-BUN-002`).

The next period of an add-on ends on the next day a cycle of the plan ends on: by the month on the
plan's day of the month, by the year on its day and month. An add-on billed with the plan that
follows it into the year is charged from 1 December to 16 November, where the plan's year ends: 350
of 365 days. Where the day moves again before the period is over, only the last day counts. A
period already charged stays as it is.

A renewal job that runs late charges what a punctual one does where the plan's day has not moved
since the end of the period it missed. Where it has, the next period runs from that end to the day
the plan moved to, at its share of the price: other periods than a punctual job cuts, and still no
day is paid twice and none left out.

The same day and the same share hold wherever they are named: the end a cancellation lands on and
what its preview says is saved, the day an add-on retirement is told for, the period a tax is stated
for, and what a promotion, a price held or a reduction for a feature withdrawn takes off. Off the
short period comes its share of each, and all of them together no more than it costs.

Where it stops: a contract counts every period of an add-on as a whole one (`SC-PRIC-012`), also the
short one, by the month and by the year alike, and what comes off it the same way. It states 7.50
more here than the account asks in that year, and for an add-on that costs nothing it states
nothing. A reduction for a feature withdrawn counts there for the share its days have of the short
period.

_Source:_ #339 (decided 2026-12-24)

### SC-BUN-104 — Where a plan's billing day moves, its add-on pays each day once

🟢 💰 A tenant pays 15 a month for DMS, paid to 1 December, and on 16 November moves its plan to
yearly billing, which bills it on the 16th from then on. DMS runs to 1 December as paid. The period
after it is short: to 16 December, the plan's new day, at 7.50, which is 15 of its 30 days. Whole
months follow from there. The tenant pays no day twice, no month's price covers more than a month,
and the add-on ends its periods on the plan's days again (`SC-BUN-002`).

The next period of an add-on ends on the next day a cycle of the plan ends on: by the month on the
plan's day of the month, by the year on its day and month. An add-on billed with the plan that
follows it into the year is charged from 1 December to 16 November, where the plan's year ends: 350
of 365 days. Where the day moves again before the period is over, only the last day counts. A
period already charged stays as it is.

A renewal job that runs late charges what a punctual one does, also where a plan change moved the
plan's day before it came: the change first charges the add-on up to the day the plan was billed on
until then (`SC-PRIC-153`), and the next period is the short one. Where the application moved that
day itself and charged nothing first, the next period runs from the end of the one missed to the day
the plan moved to, at its share of the price: other periods than a punctual job cuts, and still no
day is paid twice and none left out.

The same day and the same share hold wherever they are named: the end a cancellation lands on and
what its preview says is saved, the day an add-on retirement is told for, the period a tax is stated
for, and what a promotion, a price held or a reduction for a feature withdrawn takes off. Off the
short period comes its share of each, and all of them together no more than it costs.

Where it stops: a contract counts every period of an add-on as a whole one (`SC-PRIC-012`), also the
short one, by the month and by the year alike, and what comes off it the same way. It states 7.50
more here than the account asks in that year, and for an add-on that costs nothing it states
nothing. A reduction for a feature withdrawn counts there for the share its days have of the short
period.

_Source:_ #339 (decided 2026-12-24 and 2026-12-27)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-paid-period-is-read-as-it-was-billed.test.js`
    - months of an add-on beside a year of its plan, once the plan is billed on the 31st
        - ${what}: a month paid before stays as it was
    - periods of an add-on charged for the first time after its plan changed
        - a month whose add-on then follows the plan into a year, ${what}: 15, less 5.20
        - a month the renewal had opened on the day of the change, a few hours before it: a month
        - two months of one that follows the plan into a year, each a month
        - ${what}, each to the day the plan was billed on then
        - whose window no job had moved since October: November to the day of the change, then a
          month
- `packages/nest/tests/an-add-on-pays-each-day-once.test.js`
    - an add-on by the month whose plan moves to another day
        - ${what}: ${next}, then whole months
    - an add-on whose plan moves to another day, the rest of its course
        - the renewal job three months late charges what a punctual one does
        - the plan’s day moved while the job was out, after the month it missed began: to that day,
          each day once
        - first charged after the plan moved: every day from its account’s first is charged once
        - moved twice before the period is over, only the last day counts
        - moved again after a short period, there is a second one
        - cancelled ${what}: it is charged up to the day it ends
        - billed with the plan, it follows into the year up to where the plan’s ends
        - the plan changed later on the day the period ended, ${what}
        - the year it follows into on that day, cut short by the end of the subscription, costs its
          share
    - a plan whose window opens two days after the one before it ended
        - both ${cycle.toLowerCase()}: the plan pays nothing for them, the add-on their share
    - what comes off the short period of an add-on
        - ${what}, in the account and in the contract
        - DMS free all year is stated at nothing, the plan turned yearly on ${on}
        - a feature withdrawn takes off the days it is missing in, at their share
        - DMS free and billed with a plan that turned yearly is stated at nothing, in a year of its
          price
        - a contract by the month counts it as a whole month, ${what}: ${total}
        - a contract written before the renewal ran counts from where the short period ends
    - the day an add-on retirement is told for, the plan moved to another day
        - by the month, it is the plan’s day
        - by the year, it is the end of the plan’s year and not of a year of its own
        - a change still to come moves it from the period after the one it lands in
        - a year that opens in the hour the clocks skip later: the moment its months end, to the
          minute
    - the next end of an add-on’s period, whatever day the one before it ended on
        - ${cycle.toLowerCase()} in ${timeZone}: the plan’s next day, never later than a whole cycle
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - what a cancellation preview quotes
        - where the plan moved to another day › ${what}: ${savedNet}

<!-- END proof -->

### SC-BUN-004 — A tenant on a monthly plan cannot book a yearly add-on

🟢 The plan would end twelve times before the add-on's first period did, and each of those is a
moment the tenant could be left committed to something that grants nothing.

_Source:_ #222 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-booking-fits-every-plan-ahead.test.js`
    - the preview of such a booking
        - names every reason an add-on cannot run beside the plan of today, at once
- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - which cycles a bundle may be sold on
        - every combination, not three of the four
        - ${bundle} bundle on a ${plan} plan is ${allowed ? 'allowed' : 'refused'}

<!-- END proof -->

### SC-BUN-005 — A tenant on a yearly plan chooses the rhythm each add-on is billed in

🟢 Preselected to the plan's own rhythm, so a tenant who does nothing gets what they would have got
before. On a monthly plan no control appears: a question with one answer is not a question.

_Source:_ #234

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-bundle-booking-row-becomes-a-record.test.js`
    - a bundle booking row becomes a record
        - every column is carried over as it is
        - both rhythms are read
        - a booking made before the billing columns existed reads as null throughout
        - a schema without the billing columns reads the same as one holding nulls
        - a switch scheduled for the end of the term is carried over, version and moment
        - what was agreed by the booking and by the switch it scheduled is read from their columns
        - a schema without the columns of a scheduled switch reads as none scheduled
        - a rhythm of '${value}' stops the read, naming the row
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - the request bodies a tenant can send
        - a booking needs a version id, and it must be one
        - the rhythm is one of two words, and nothing else
        - the rhythm is optional — omitting it means the plan’s, and so does null
        - a minimum term is a whole number of months within ten years
        - a preview takes the same rhythm the booking does
        - a preview asks about exactly one thing, and either is optional alone
        - a cancellation may name the date its page showed, and no other text in its place
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - a bundle billed in its own rhythm
        - a monthly bundle on a yearly plan is quoted monthly, over its own month
        - without a cycle it still quotes the plan’s
        - a yearly bundle beside a monthly plan is refused, not quoted
        - a bundle with no price in the asked rhythm is refused, not given away
        - the preview names the day the plan takes the bundle down with it
        - a plan that runs on names no end at all
- `packages/ui-vue/tests/use-tenant-subscription-bundles.test.js`
    - useTenantSubscriptionBundles
        - the endpoint is required — there is no prefix the platform could guess
        - load() maps the wire dates on a record onto Dates
        - the booking’s own period arrives as dates, not as wire strings
        - a booking with no period of its own keeps null, not the epoch
        - a nullable date that is set is mapped too
        - load() keeps the list usable and reports the failure on `error`
        - a 204 to load() is an empty list, not a failure
        - add() prepends the new bundle and sends the token
        - without a token no Authorization header is invented
        - cancel() replaces the row it cancelled
        - cancel() sends the day the page showed
        - switchToReplacement() posts the version shown to the booking’s switch, then reloads
        - acceptVersionOffer() posts the version shown to the booking’s offer, then reloads
        - acceptVersionOffer() sends the kind of offer the page showed
        - load() reads a switch scheduled for the end of the term as a date
        - a mutation the server answered without a body says the change may have landed
        - a mutation that failed outright is not that — it says check the status
        - autoLoad fetches without being asked
- `packages/ui-vue-tenant/tests/component/a-bundle-is-bought-in-a-rhythm.test.ts`
    - a monthly plan offers no choice
        - no control appears, because there is one legal answer
        - the card quotes the monthly price with the monthly unit
        - buying sends the rhythm rather than leaving it to be guessed
    - a yearly plan offers both
        - the control appears, preselected to the plan — nobody is repriced by an upgrade
        - switching moves the price and the unit together
        - buying sends what was chosen, not what the plan is
    - a bundle that is not sold in the chosen rhythm
        - is not offered, and says why instead of showing a price
        - becomes bookable again when the other rhythm is chosen
        - keeps the reason that actually explains it when it is already booked
    - a plan whose rhythm changes underneath the section
        - an untouched control follows the plan when it turns yearly
        - a rhythm the tenant chose survives a plan change that still offers it
        - a choice the plan took away does not come back as a choice
        - drops a selection the plan no longer offers
    - what a booked bundle says it costs
        - a yearly booking states the yearly charge, not a monthly figure
        - a monthly booking beside a yearly plan reads as monthly
        - a price only an override supplies is shown, though no catalogue price exists
        - a booking from before the rhythm was recorded takes the plan's
        - a price the server did not send is joined from the catalogue in the booking's rhythm
        - a price the server resolved to nothing is shown as nothing

<!-- END proof -->

### SC-BUN-006 — The price an add-on is advertised at is the price it is booked at

🟢 💰 Including its unit. A card saying "per month" beside a yearly plan is the figure a tenant
compares add-ons by, and comparing by the wrong one is a decision made on wrong information even
when the confirmation later shows the right amount.

_Source:_ #234

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-price-belongs-to-a-plan-and-a-rhythm.test.js`
    - the price a booking is billed at
        - follows the rhythm the booking was made in
        - a monthly booking beside a yearly plan is billed monthly
        - a booking from before the rhythm was recorded takes the plan’s
        - a plan-specific override is what the tenant on that plan is billed
        - a booking whose version has vanished reports no price rather than a wrong one
- `packages/nest/tests/the-catalogue-quotes-what-the-contract-takes.test.js`
    - every price the public catalogue names for an add-on
        - is the list price a sign-up concluding that choice puts into its contract
        - is, after its promotion, what that sign-up is charged
        - is what a tenant on that plan is quoted for booking it
        - is missing exactly where a sign-up and a booking are both refused

<!-- END proof -->

### SC-BUN-007 — An add-on with no price in the chosen rhythm is shown as unavailable

🟢 Rather than as a button the server will refuse.

_Source:_ #234

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-price-belongs-to-a-plan-and-a-rhythm.test.js`
    - the prices a store is shown
        - are resolved for the plan, in both rhythms
        - carry an override that is the only price there is
        - a bundle sold in one rhythm only says so for the other
        - an id nobody knows is left out rather than answered with nulls
        - asking for nothing costs nothing
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - a tenant books a bundle
        - on a running plan it gets a window on the plan’s day
        - during a trial it is booked, and waits for a window rather than inventing one
        - a plan that has no price for it refuses the booking outright
        - …while a plan the override does not touch books it happily
- `packages/ui-vue/tests/use-tenant-billing-catalog.test.js`
    - useTenantBillingCatalog
        - load() reads all three endpoints under the default prefix
        - a trailing slash in the prefix does not become a double slash
        - the wire form of a bundle becomes the shape the page renders
        - the optional wire fields default rather than arriving as undefined
        - a missing /bundles endpoint is not fatal — the plan page still renders
        - a failing /plans clears what it could not load
        - a client that resolves with status 0 fails the load rather than emptying it
        - a client that rejects is reported, not swallowed
        - it loads on its own unless the consumer says otherwise

<!-- END proof -->

### SC-BUN-008 — An add-on carries no commitment unless an operator configures one

🟢 The default is none. A twelve-month commitment nobody asked for is a different product, and it
made "cancellable to the next period end" impossible for eleven of those months.

_Source:_ #239

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/bundle-defaults-are-decided-once.test.js`
    - what a new draft starts from
        - an omitted quota map is empty, not absent
        - an omitted price is null, not zero
        - an unstated bundle is marketed
        - …and an explicit false stays false
        - an omitted change note is empty, and lineage is null
        - everything given is passed through untouched
        - it says nothing about validity windows
    - what a new bundle stem starts from
        - an omitted description or icon is null, not an empty string
        - an unstated sort order is zero, and an explicit zero survives
        - an omitted translation map is empty
        - the identity fields are carried straight over
    - reading a stored stem back
        - dates become ISO strings, because that is what the row type says
        - a retired stem carries its date rather than a flag
        - an i18n map is passed through
        - anything that is not a map becomes one
    - the fields a caller actually gave
        - an omitted field is not in the patch at all
        - an explicit null is kept, because somebody chose it
        - falsy values are values
        - a key that was not asked for is not in the patch
        - an empty patch is empty, not undefined
- `packages/nest/tests/an-add-on-comes-out-at-its-period-end.test.js`
    - a commitment an operator did configure
        - binds inside it, and still cannot outlast the plan
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — addBundleToSubscription
        - a booking commits the tenant to nothing unless somebody says so
        - an operator who wants a commitment still gets one
        - a commitment ends on its day of the month in the installation’s zone
        - minimumTermMonths=0 → null (no minimum term)
        - plan compatibility check: 422 BUNDLE_INCOMPATIBLE_WITH_PLAN on the wrong plan
        - plan compatibility: empty planIds array = all plans allowed
        - idempotency: second booking of the same bundle version → 422 BUNDLE_ALREADY_SUBSCRIBED
        - draft (publishedAt=null) → 422 BUNDLE_VERSION_NOT_PUBLISHED
        - custom defaultMinimumTermMonths from the config token takes effect
- `packages/nest/tests/the-till-closes-with-the-subscription.test.js`
    - what a bundle may commit to
        - never past the parent, when the parent ends first
        - and its own term when that ends first
        - and no term at all where the caller asked for none
        - and the full term where nothing ends the parent

<!-- END proof -->

### SC-BUN-009 — An add-on can be cancelled at any time and ends with the period it is in

🔵 _(Superseded on 2026-10-06 by `SC-BUN-063`.)_ Up to the moment its next period begins. The premise
behind it is that no money is ever paid back: the tenant pays for the period they are in, it ends
normally, and no refund arises.

_Source:_ #239 · #212

### SC-BUN-063 — An add-on can be cancelled at any time and ends with the period it is in

🔵 _(Superseded on 2026-12-07 by `SC-BUN-069`.)_ Up to the moment its next period begins. Cancelling
pays nothing back: the tenant pays for the period they are in, and it ends normally. Ending a
booking at once is a different act, open only while a feature it grants is withdrawn (`SC-BUN-062`).

_Source:_ #239 · #212 · #357

### SC-BUN-069 — An add-on can be cancelled at any time and ends with the period it is in

🔵 _(Superseded on 2026-12-07 by `SC-BUN-073`.)_ Up to the moment its next period begins. Cancelling
pays nothing back: the tenant pays for the period they are in, and it ends normally. Ending a
booking at once is a different act: open while a feature it grants is withdrawn (`SC-BUN-062`), and
done by a plan change made now whose new plan includes the add-on (`SC-CHG-029`).

_Source:_ #239 · #212 · #357 · #539

### SC-BUN-073 — An add-on can be cancelled at any time and ends with the period it is in

🔵 _(Superseded on 2026-12-27 by `SC-BUN-103`.)_ Up to the moment its next period begins. Cancelling
pays nothing back: the tenant pays for the period they are in, and it ends normally. Ending a
booking at once is a different act: open while a feature it grants is withdrawn (`SC-BUN-062`), and
done where the plan or another add-on comes to hold every feature of the add-on (`SC-CHG-039`,
`SC-CHG-049`, `SC-CHG-031`, `SC-BUN-085`, `SC-SUB-054`).

_Source:_ #239 · #212 · #357 · #539

### SC-BUN-103 — An add-on can be cancelled at any time and ends with the period it is in

🟢 💰 Through the whole of the period's last day, in the installation's time zone: where a month ended
at 14:00 and nothing has opened or charged the next one yet, a cancellation at 15:00 still ends the
add-on at 14:00, and the next month is never charged. From the next day on, or once a renewal has
opened it or a change has charged it, even one then refused (`SC-PRIC-153`), the next period is the
one it is in. Cancelling pays nothing back: the tenant pays for the period
they are in, and it ends normally. Ending a booking at once is a different act: open while a feature
it grants is withdrawn (`SC-BUN-062`), and done where the plan or another add-on comes to hold every
feature of the add-on (`SC-CHG-054`, `SC-CHG-049`, `SC-CHG-031`, `SC-BUN-085`, `SC-SUB-061`).

_Source:_ #239 · #212 · #357 · #539 · #339 (decided 2026-12-27)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a plan change beside what writes the account and the subscriber, against PostgreSQL
        - a late renewal once the cancellation of an add-on is decided: refused, and asked again it
          ends with the month opened
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a plan change beside what writes the account and the subscriber, against PostgreSQL
        - a late renewal once the cancellation of an add-on is decided: refused, and asked again it
          ends with the month opened
- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - cancelling one, against its own period
        - a monthly booking ends with its month, not with the plan’s year
        - a booking from before the columns existed still ends with the plan
        - a minimum term still outranks the period when it runs longer
        - on the last day of its month it leaves with it, but not for a later day the caller names
        - and the parent’s end still caps both
- `packages/nest/tests/a-cancellation-before-a-late-renewal-lands-as-after-one-on-time.test.js`
    - an add-on cancelled before a late renewal
        - ${when}, ${name}: ends on ${ends.toISOString().slice(0, 10)}, ${addOn}
        - one that records no period of its own ends with the plan’s that runs
        - and with the day the renewal counts from, where the row records no billing day
    - an add-on cancelled on the last day of a period no renewal has followed
        - ${what}, ${after}: ${ends.toISOString().slice(0, 10)}
        - one without a period of its own, ${when}: with the plan’s, ${ends.toISOString().slice(0,
          10)}
        - whose next month a renewal opened that same afternoon ends with that one
        - ${name}: neither pays for the month after
    - an add-on cancelled on that afternoon while its next month is opened
        - ${what}: refused as changed, and asked again it ends with the month paid
        - one without a period of its own, beside a change into a year: ends at 14:00, and December
          is not charged
        - nothing opens it: ends at 14:00, and that month is the last one paid
        - another tab cancels it first: said to be cancelled, on the day that one named
- `packages/nest/tests/a-read-only-tenant-may-still-leave.test.js`
    - a read-only tenant leaving
        - is let through cancelling an add-on, an invoice unpaid notwithstanding
- `packages/nest/tests/an-add-on-comes-out-at-its-period-end.test.js`
    - a monthly add-on beside a yearly plan
        - commits to nothing and runs to the plan’s billing day
        - cancelling lands at the end of the period it is in
        - cancelled ${when}, it runs to ${endsOn}
    - a yearly add-on beside a yearly plan
        - commits to nothing and ends with the plan period that pays for it
        - cancelling lands at that same end, not a year after the booking
- `packages/nest/tests/an-add-on-has-no-notice-period.test.js`
    - cancelling an add-on
        - on the last day of the period still ends with that period
        - on the first day of the period ends with the same period
        - a minimum term still binds, because that is what was committed to
        - and the plan ending first caps it, because the add-on cannot outlive it
        - a booking with no period of its own ends when it was declared
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - SubscriptionBundlePreviewService — previewCancel
        - effectiveAt = period end when minimum term expired
        - minimum term binds beyond period end → effectiveAt + warning
        - a retirement told for the booking lets it go at the period end, with no term to warn of
        - already canceled → blocker
        - foreign subscription → NotFound (no cross-tenant leak)
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — cancelBundleFromSubscription
        - canceledEffectiveAt = currentPeriodEnd when the minimum term has already elapsed
        - canceledEffectiveAt = minimumTermEndsAt when the minimum term is longer than the period
        - the page showed ${what}: ${cancelled ? 'cancelled' : 'refused as changed'}
        - second cancellation → 422 SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED
        - unknown ID → 404
- `packages/ui-vue-tenant/tests/component/a-refused-cancellation-of-an-add-on-says-why.test.ts`
    - an add-on the tenant cancels
        - is said not to have ended where its next month was opened meanwhile, and ends once asked
          again
- `packages/ui-vue-tenant/tests/component/an-add-on-cancelled-from-a-page-gone-stale.test.ts`
    - refused because the add-on went on to its next month: the dialog names the new day, and
      confirming it ends the add-on

<!-- END proof -->

### SC-BUN-105 — An add-on ends on the day its page showed, or the tenant is asked again

🟢 💰 Before an add-on is cancelled the dialog names the day it ends on, and the confirmation carries
that day. A dialog can stay open while a renewal, or a change of plan in another tab, charges the
add-on for a further period. Where the add-on ends on another day by the time the tenant confirms,
nothing is written: the dialog says that the subscription changed and names the day that holds now.
With a year paid to 1 December, a dialog opened that morning and confirmed after the renewal, the
tenant reads 1 December of the next year before they agree to it.

Where it stops: a page that names no day is not compared, and the add-on ends with the period it is
in as the cancellation arrives (`SC-BUN-103`). The page that lists a tenant's add-ons asks whether to
cancel at the next possible date, and shows the day afterwards.

_Source:_ #339 (decided 2026-12-28)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-before-a-late-renewal-lands-as-after-one-on-time.test.js`
    - an add-on cancelled from a dialog left open
        - ${what}: refused as changed, and asked again it ends on the day named then
        - a page that names no day is not compared: it ends with the month a renewal opened
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - the request bodies a tenant can send
        - a cancellation may name the date its page showed, and no other text in its place
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — cancelBundleFromSubscription
        - the page showed ${what}: ${cancelled ? 'cancelled' : 'refused as changed'}
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - an add-on is cancelled naming the day the page showed, and none where it showed none
- `packages/ui-vue/tests/use-tenant-subscription-bundles.test.js`
    - useTenantSubscriptionBundles
        - cancel() sends the day the page showed
- `packages/ui-vue-tenant/tests/component/an-add-on-cancelled-from-a-page-gone-stale.test.ts`
    - refused because the add-on went on to its next month: the dialog names the new day, and
      confirming it ends the add-on

<!-- END proof -->

### SC-BUN-010 — The period an add-on ends at is its own, not the plan's

🟢 For a monthly add-on beside a yearly plan those are up to eleven months apart, and reading the
plan's boundary kept a cancelled booking committed and billed until the annual renewal.

_Source:_ #222 · release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - cancelling one, against its own period
        - a monthly booking ends with its month, not with the plan’s year
        - a booking from before the columns existed still ends with the plan
        - a minimum term still outranks the period when it runs longer
        - on the last day of its month it leaves with it, but not for a later day the caller names
        - and the parent’s end still caps both
- `packages/nest/tests/an-add-on-comes-out-at-its-period-end.test.js`
    - a monthly add-on beside a yearly plan
        - commits to nothing and runs to the plan’s billing day
        - cancelling lands at the end of the period it is in
        - cancelled ${when}, it runs to ${endsOn}
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - a bundle billed in its own rhythm
        - a monthly bundle on a yearly plan is quoted monthly, over its own month
        - without a cycle it still quotes the plan’s
        - a yearly bundle beside a monthly plan is refused, not quoted
        - a bundle with no price in the asked rhythm is refused, not given away
        - the preview names the day the plan takes the bundle down with it
        - a plan that runs on names no end at all
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — cancelBundleFromSubscription
        - canceledEffectiveAt = currentPeriodEnd when the minimum term has already elapsed
        - canceledEffectiveAt = minimumTermEndsAt when the minimum term is longer than the period
        - the page showed ${what}: ${cancelled ? 'cancelled' : 'refused as changed'}
        - second cancellation → 422 SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED
        - unknown ID → 404

<!-- END proof -->

### SC-BUN-011 — An add-on has no notice period

🟢 Cancelling one takes effect at the end of its own period, or at the end of its commitment where
that runs longer, or at the plan's end where that comes first — whenever it is declared, including
on the last day. An add-on hangs off the plan that pays for it, its commitment is the minimum
term, and a second waiting period on top is one nobody could explain to a customer.

_Source:_ #230 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-add-on-has-no-notice-period.test.js`
    - the bundle path does not consult a notice period
        - no source file on that path names anything that carries one
        - the effective date is decided from the booking alone
    - cancelling an add-on
        - on the last day of the period still ends with that period
        - on the first day of the period ends with the same period
        - a minimum term still binds, because that is what was committed to
        - and the plan ending first caps it, because the add-on cannot outlive it
        - a booking with no period of its own ends when it was declared

<!-- END proof -->

### SC-BUN-012 — An add-on can never be committed past the subscription that pays for it

🟢 Its commitment is capped at the plan's end, read afresh when the cancellation is worked out — a
cap applied at booking cannot see a cancellation that had not happened yet.

_Source:_ #221 · #222

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-plan-change-cannot-strand-a-bundle.test.js`
    - moving to a shorter cycle with a longer add-on booked
        - a yearly add-on blocks the move to a monthly plan
        - the blocker names the add-on and the date it runs to, so the tenant can act
        - and says both in either language, not only in the English message
        - the German sentence carries no English cycle word
        - staying on the yearly cycle is not blocked
        - a monthly add-on does not block a monthly plan
        - an add-on with no rhythm of its own follows the plan and blocks nothing
        - no active bookings, nothing to block
        - a consumer without the bundle module is not blocked by bookings it cannot have
        - moving to a LONGER cycle with a monthly add-on is fine
        - where no period is stored, the date is the plan's period end or a longer commitment
        - where its period is over and no renewal has come, the date is the end of the one that runs
    - a plan change, and an add-on told it continues on another version
        - is refused where the version it continues on cannot run beside the target plan, naming
          that version
        - goes through where that version can run beside it
        - a switch the booking took for the end of its term is asked the same way, from its date
        - a switch the booking took lifts no minimum term from the day it can end
        - where it took a switch for after the retirement’s date, asks the switch’s version as well
        - where its switch lands before the retirement’s date, asks the switch’s version and not the
          replacement
        - asks the replacement where the switch lands on the retirement’s date, and not where it
          lands a moment before
        - asks nothing of a version after a date by which the booking ends
        - counts no minimum term while the retirement is ahead, whichever version stands in the way
        - asks nothing of a booking that ends before its version would change
        - asks nothing of a booking whose subscription ends by its date, and asks one that runs past
          it
        - tells a booking under a minimum term to cancel, which the retirement lets it do
        - names the end of its period as well where the version it is on cannot run beside the plan
        - names the day it can end instead once the date has passed and the move is still to come
        - names the day a booking cancelled already ends, which cancelling again cannot move
        - and never tells its holder to cancel it, which the cancel route would refuse
        - asks nothing of a retirement told for a version the booking is no longer on
    - the days a plan change blocked by an add-on names
        - are the last day the add-on runs and the first without it, in the installation’s zone
        - in UTC where the settings name none
        - the day a booking continues on another version is read in that zone too
- `packages/nest/tests/an-add-on-comes-out-at-its-period-end.test.js`
    - a commitment an operator did configure
        - binds inside it, and still cannot outlast the plan
- `packages/nest/tests/the-till-closes-with-the-subscription.test.js`
    - what a bundle may commit to
        - never past the parent, when the parent ends first
        - and its own term when that ends first
        - and no term at all where the caller asked for none
        - and the full term where nothing ends the parent

<!-- END proof -->

### SC-BUN-013 — A commitment of none stays none

🟢 Capping an uncommitted booking at the plan's end would invent a commitment: the booking could then
not be cancelled until the plan ended, which is the opposite of what "no commitment" is for.

_Source:_ #222

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/bundle-defaults-are-decided-once.test.js`
    - what a new draft starts from
        - an omitted quota map is empty, not absent
        - an omitted price is null, not zero
        - an unstated bundle is marketed
        - …and an explicit false stays false
        - an omitted change note is empty, and lineage is null
        - everything given is passed through untouched
        - it says nothing about validity windows
    - what a new bundle stem starts from
        - an omitted description or icon is null, not an empty string
        - an unstated sort order is zero, and an explicit zero survives
        - an omitted translation map is empty
        - the identity fields are carried straight over
    - reading a stored stem back
        - dates become ISO strings, because that is what the row type says
        - a retired stem carries its date rather than a flag
        - an i18n map is passed through
        - anything that is not a map becomes one
    - the fields a caller actually gave
        - an omitted field is not in the patch at all
        - an explicit null is kept, because somebody chose it
        - falsy values are values
        - a key that was not asked for is not in the patch
        - an empty patch is empty, not undefined
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — addBundleToSubscription
        - a booking commits the tenant to nothing unless somebody says so
        - an operator who wants a commitment still gets one
        - a commitment ends on its day of the month in the installation’s zone
        - minimumTermMonths=0 → null (no minimum term)
        - plan compatibility check: 422 BUNDLE_INCOMPATIBLE_WITH_PLAN on the wrong plan
        - plan compatibility: empty planIds array = all plans allowed
        - idempotency: second booking of the same bundle version → 422 BUNDLE_ALREADY_SUBSCRIBED
        - draft (publishedAt=null) → 422 BUNDLE_VERSION_NOT_PUBLISHED
        - custom defaultMinimumTermMonths from the config token takes effect
- `packages/nest/tests/the-till-closes-with-the-subscription.test.js`
    - what a bundle may commit to
        - never past the parent, when the parent ends first
        - and its own term when that ends first
        - and no term at all where the caller asked for none
        - and the full term where nothing ends the parent

<!-- END proof -->

### SC-BUN-014 — A tenant who has already cancelled may still book an add-on for the time left

🟢 The commitment is shortened rather than the purchase refused. An add-on is priced per period
rather than per commitment, so a shorter one cannot overcharge them.

_Source:_ #221 · release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-till-closes-with-the-subscription.test.js`
    - while the subscription is running
        - a bundle can be booked, priced and reactivated
        - and a cancellation still to come does not close it either
        - and cancelling a bundle still re-freezes, carrying the ending

<!-- END proof -->

### SC-BUN-015 — Ending with the plan is not a cancellation

🔵 _(Superseded on 2026-10-06 by `SC-BUN-064`.)_ No notice is given and none is needed, and the
period the add-on is in when the plan ends is not refunded. The alignment exists so that day is a
period boundary in the first place.

_Source:_ #222

### SC-BUN-064 — An add-on ending with its plan is not refunded, unless a withdrawal ends it at once

🟢 💰 Ending with the plan is not a cancellation: no notice is given and none is needed, and the
period the add-on is in when the plan ends is not refunded — the alignment exists so that day is a
period boundary in the first place. Where the subscription ends at once while a feature it holds is
withdrawn, the add-on's unused rest is credited with the plan's (`SC-PRIC-075`).

_Source:_ #222 · #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-withdrawn-feature-is-charged-less.test.js`
    - ending at once while the feature is withdrawn
        - credits the unused rest of the plan and of every add-on, net of the reduction
        - credits nothing for an end the account was not told was at once

<!-- END proof -->

### SC-BUN-016 — A tenant reads what a booking commits to before confirming it

🔵 _(Superseded on 2026-10-06 by `SC-BUN-065`.)_ When the first period ends, when the plan it hangs
on ends, and plainly that a shortened booking is not refunded. The no-refund rule is fair only if it
is read before the decision rather than discovered after it, and it is stated as a plain sentence
rather than a warning, because it holds for every booking and a warning that always fires teaches
people to skip warnings.

_Source:_ #222

### SC-BUN-065 — A tenant reads what a booking commits to before confirming it

🔵 _(Superseded on 2026-12-07 by `SC-BUN-070`.)_ When the first period ends, when the plan it hangs
on ends, and plainly that a shortened booking is not refunded. The no-refund rule is fair only if it
is read before the decision rather than discovered after it, and it is stated as a plain sentence
rather than a warning, because it holds for every booking a tenant shortens by choice and a warning
that always fires teaches people to skip warnings. The one shortening that is credited — ending at
once while a feature the booking grants is withdrawn (`SC-BUN-062`) — is not a choice made when
booking.

_Source:_ #222 · #357

### SC-BUN-070 — A tenant reads what a booking commits to before confirming it

🔵 _(Superseded on 2026-12-07 by `SC-BUN-074`.)_ When the first period ends, when the plan it hangs
on ends, and plainly that a shortened booking is not refunded. The no-refund rule is fair only if it
is read before the decision rather than discovered after it, and it is stated as a plain sentence
rather than a warning, because it holds for every booking a tenant cancels and a warning that always
fires teaches people to skip warnings. The two ends that are credited — ending at once while a
feature the booking grants is withdrawn (`SC-BUN-062`), and the end a plan change made now brings to
an add-on the new plan includes (`SC-CHG-029`) — are not choices made when booking.

_Source:_ #222 · #357 · #539

### SC-BUN-074 — A tenant reads what a booking commits to before confirming it

🟢 When the first period ends, when the plan it hangs on ends, and plainly that a shortened booking
is not refunded. The no-refund rule is fair only if it is read before the decision rather than
discovered after it, and it is stated as a plain sentence rather than a warning, because it holds
for every booking a tenant cancels and a warning that always fires teaches people to skip warnings.
The two ends that are credited — ending at once while a feature the booking grants is withdrawn
(`SC-BUN-062`), and the end of an add-on the plan or another add-on comes to hold whole
(`SC-CHG-054`, `SC-CHG-049`, `SC-CHG-031`, `SC-BUN-085`, `SC-SUB-061`) — are not choices made when
booking. Where the booking itself ends another add-on, the tenant reads that too before confirming:
which, and what it credits (`SC-BUN-085`).

_Source:_ #222 · #357 · #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/subscription-bundle-preview.test.js`
    - SubscriptionBundlePreviewService — previewAdd
        - proration: prorated amount until period end + next-period price
        - YEARLY cycle uses yearlyNet, plan-specific pricing override wins
        - TRIAL: no proration (no paid period yet)
        - the preview quotes no commitment, because a booking makes none
        - the preview quotes a commitment an operator configured
        - the preview quotes a commitment ending on its day in the installation’s zone
        - redundancy (AK-13): feature already in plan → hint + warning
        - redundancy: feature already in another active bundle → hint with bundleKey + warning
        - requires (#35): uncovered dependency → missingRequires + blocker
        - requires: coverage by plan or active bundle → no blocker
        - requires: without CatalogEntryRepository no check (graceful)
        - self-service policy: sales-only bundle → blocker BUNDLE_NOT_SELF_SERVICE
        - blocker: plan-incompatible + already booked
        - unknown bundle version → NotFound
- `packages/nest/tests/the-till-closes-with-the-subscription.test.js`
    - what the dialog promises before the booking
        - states the capped term, not the uncapped one
        - and the full term where nothing ends the parent
- `packages/ui-vue-tenant/tests/component/a-booking-names-the-add-ons-it-ends.test.ts`
    - the booking’s dialog names the add-ons the booking ends
        - names an add-on that ends with what it credits, and what is left to pay (Example L)
        - says what the credit leaves over goes to the account
        - names an add-on that ends with nothing to credit, and no sum
        - names the last day of one cancelled for later that runs on beside it
        - says the ending once, in its lines, and not again among the warnings
        - says nothing of add-ons where the booking touches none, or the server names none
- `packages/ui-vue-tenant/tests/component/a-booking-states-what-it-commits-to.test.ts`
    - the first period is named before it is agreed to
        - the date the first period runs to is on the screen
        - a booking with no period to align to says nothing rather than nothing-as-a-date
    - the minimum term says its length and its last day
        - in %s, over %i
    - ending with the plan is stated, not left to be discovered
        - a plan that is already ending names the day
        - a plan that runs on shows no end date
        - the no-refund rule holds whether or not the plan is ending
        - a cancellation preview does not repeat the booking terms
    - a reason the booking cannot be made reads in the chosen language
        - each of two reasons with one code, with its own values
        - and read again in another order, each still keeps its own
    - a reason against the plan of today reads as a sentence, not as data
        - naming the plan rather than the version, and the rhythm in words of its own
    - an add-on the tenant already holds is refused on the screen, by its code
        - in ${locale}, naming what covers it, and the booking cannot be confirmed
    - what is confirmed stands directly above the confirmation, outside what scrolls
        - the price, the first period and the term of a booking
        - the day a cancellation lands and what it saves
        - while what is asked is loading, no terms — and the region is there to announce them
    - a feature the tenant has already
        - is said to be in the plan or the add-on, by its name
        - in English with English quotation marks, and by the key without a name

<!-- END proof -->

### SC-BUN-017 — An add-on without a price cannot be published

🟢 For every plan the add-on is offered to, a price has to resolve in that plan's rhythm — from the
add-on's own price or from an override set for that plan. A published add-on with no price was
bookable and handed over its features for nothing, and nobody downstream could tell that from a
deliberately free one. Catching it at publication puts the mistake at the operator's desk rather
than at a tenant's checkout.

_Source:_ #222 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - a bundle nobody can be charged for is not booked
        - a rhythm the bundle has no price in is refused
        - the rhythm it does have a price in goes through
        - a plan override that resolves nothing is refused as well
        - an override that resolves a price for one plan books for that plan
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - an operator publishes a bundle
        - a base price is enough
        - a price only for one plan is enough — that plan can buy it
        - no price anywhere is refused, and the message says why
        - an explicit zero is refused as a zero, not as a missing price
        - a bundle a compatible plan could not buy is refused, naming plan and cycle
        - …and the same bundle restricted to a monthly-only plan publishes
        - a plan override adds the cycle the base price is missing
        - …and an override that nulls a cycle takes that plan’s price away
        - without a plan repository the catalogue cannot be derived, so nothing is claimed
        - an override that removes the price for one plan still publishes

<!-- END proof -->

### SC-BUN-018 — A yearly price is never derived from a monthly one

🟢 💰 Multiplying by twelve invents a price nobody set. If a yearly price were always twelve monthly
ones, there would be no reason to have two figures.

_Source:_ #222

### SC-BUN-019 — What an add-on costs depends on the plan beside it and the rhythm it is billed in

🟢 💰 Not on the add-on alone. An operator may price the same add-on differently for one plan, or give
it its only price there.

_Source:_ #234

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-price-belongs-to-a-plan-and-a-rhythm.test.js`
    - the price a booking is billed at
        - follows the rhythm the booking was made in
        - a monthly booking beside a yearly plan is billed monthly
        - a booking from before the rhythm was recorded takes the plan’s
        - a plan-specific override is what the tenant on that plan is billed
        - a booking whose version has vanished reports no price rather than a wrong one
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - an operator publishes a bundle
        - a base price is enough
        - a price only for one plan is enough — that plan can buy it
        - no price anywhere is refused, and the message says why
        - an explicit zero is refused as a zero, not as a missing price
        - a bundle a compatible plan could not buy is refused, naming plan and cycle
        - …and the same bundle restricted to a monthly-only plan publishes
        - a plan override adds the cycle the base price is missing
        - …and an override that nulls a cycle takes that plan’s price away
        - without a plan repository the catalogue cannot be derived, so nothing is claimed
        - an override that removes the price for one plan still publishes
- `packages/ui-vue/tests/an-add-on-costs-what-its-plan-says.test.js`
    - an add-on beside a chosen plan
        - costs the plan's price, not its own
        - with no price in the rhythm is not sold in it, rather than free
        - without an entry for the plan cannot be had with it
        - priced only through one plan is priced beside that plan
    - an add-on while no plan is chosen
        - shows its own price, marked as depending on the plan
        - priced only through a plan depends on the plan, with no figure of its own
        - that no plan sells in the rhythm is not sold in it, whatever its own price says
        - that no plan can have is not offered
- `packages/ui-vue/tests/use-subscription-draft.test.js`
    - useSubscriptionDraft — an add-on costs the chosen plan's price
        - beside a plan with an override it is charged that plan's price
        - follows the plan when the draft changes it
        - with no price beside the plan in the rhythm is neither charged nor sent, rather than 0
        - priced through one plan only is charged beside it, and dropped for a plan without it
        - is not charged while no plan is chosen, since its price depends on the plan
- `packages/ui-vue-tenant/tests/component/the-configurator-sells-what-is-priced.test.ts`
    - an add-on beside the plan a prospect has chosen
        - shows and sums the plan's price, not its own
        - follows the plan when the prospect changes it
        - with no price beside the plan in the rhythm is not available, rather than free
        - priced through one plan only is offered beside that plan, and not beside another
    - an add-on before a plan is chosen
        - shows its own price, marked as depending on the plan
        - loses the mark once a plan is chosen

<!-- END proof -->

### SC-BUN-020 — An add-on whose contents a tenant already has raises a warning, not a refusal

🔵 _(Superseded on 2026-12-01 by `SC-BUN-068`.)_ Whether the overlap comes from the plan or from
another booking, the tenant is told they would pay twice. Where a selection is fully covered by what
is already chosen, it is dropped from the price and from the booking rather than sold.

_Source:_ #212

### SC-BUN-068 — A covered add-on is refused, and one that overlaps in part is sold with a warning

🔵 _(Superseded on 2026-12-07 by `SC-BUN-071`.)_ 💰 An add-on every feature of which the tenant
already holds — through the plan it booked or through another add-on that is running — is refused by
the platform on every path of its own that would sell it: a booking, the withdrawal of a
cancellation, a checkout offer when it is priced and when it is concluded, and a contract written
with a line the contract in force does not carry. The refusal names what covers it, and the tenant's
store shows the same judgement before anything is booked. It is refused as well where a plan the
subscription is about to move to covers it, which the preview says before the booking is made.
Covered is measured against the plan the subscription booked, in the version it is bound to, not
against a plan a trial, a pilot or a wait on sales grants over it for the time being: an add-on
needed once a trial ends can be booked during the trial. Quotas do not count, and an add-on without
features is never covered. One that overlaps only in part is sold, and the tenant is told before
they confirm which features they would pay for twice. An add-on that was running before stays in its
contract and can be cancelled like any other, and the line of a cancelled add-on is never refused.

_Source:_ #539

### SC-BUN-071 — A covered add-on is refused, and one that overlaps in part is sold with a warning

🔵 _(Superseded on 2026-12-07 by `SC-BUN-075`.)_ 💰 An add-on every feature of which the tenant
already holds — through the plan it booked or through another add-on that is running — is refused by
the platform on every path of its own that would sell it: a booking, the withdrawal of a
cancellation, a checkout offer when it is priced and when it is concluded, and a contract written
with a line the contract in force does not carry. The refusal names what covers it, and the tenant's
store shows the same judgement before anything is booked. It is refused as well where a plan the
subscription is about to move to covers it, which the preview says before the booking is made.
Covered is measured against the plan the subscription booked, in the version it is bound to, not
against a plan a trial, a pilot or a wait on sales grants over it for the time being: an add-on
needed once a trial ends can be booked during the trial. Quotas do not count, and an add-on without
features is never covered. One that overlaps only in part is sold, and the tenant is told before
they confirm which features they would pay for twice. An add-on that was running before stays in its
contract and can be cancelled like any other, unless a plan change made now ends it because the new
plan includes it (`SC-CHG-029`), and the line of a cancelled add-on is never refused.

_Source:_ #539

### SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning

🟢 💰 An add-on every feature of which the tenant already holds — through the plan it booked or
through another add-on that is running — is refused by the platform on every path of its own that
would sell it: a booking, the withdrawal of a cancellation, a checkout offer when it is priced and
when it is concluded, and a contract written with a line the contract in force does not carry. The
refusal names what covers it, and the tenant's store shows the same judgement before anything is
booked. It is refused as well where a plan the subscription is about to move to covers it, which the
preview says before the booking is made. Covered is measured against the plan the subscription
booked, in the version it is bound to, not against a plan a trial, a pilot or a wait on sales grants
over it for the time being: an add-on needed once a trial ends can be booked during the trial.
Quotas do not count, and an add-on without features is never covered. One that overlaps only in part
is sold, and the tenant is told before they confirm which features they would pay for twice. An
add-on that was running before stays in its contract and can be cancelled like any other, unless
the plan or another add-on comes to hold every feature of it and ends it (`SC-CHG-054`,
`SC-CHG-049`, `SC-CHG-031`, `SC-BUN-085`, `SC-SUB-061`), and the line of a cancelled add-on is never
refused.

_Source:_ #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-covered-add-on-names-what-covers-it.test.js`
    - resolveBundleCoverage — one add-on beside the plan and the other bookings
        - covered by the plan alone, which is named
        - covered by another booking alone, which is named and the plan is not
        - covered by the plan and a booking together, both named
        - a feature the plan and a booking both hold is the plan’s
        - a feature two bookings hold is the first one’s; bookings are named in the order given
        - every feature but one held elsewhere is not covered, and names what overlaps
        - nothing in common is not covered and names nothing
        - an add-on without features — quotas only — is never covered
        - a feature listed twice is named once
    - coveredBundlesInSelection — a selection measured against the plan and the rest of it
        - drops exactly the members selectChargeableBundles leaves out
        - under mutual coverage the earlier one in the selection order falls, named by the later
        - sortOrder decides which of two mutually covering members falls
        - a member is named against the kept members only, not one dropped before it
        - a member covered by the plan and a kept member names both
        - a partly overlapping member stays, and a selection without cover drops nothing
- `packages/nest/tests/a-bundle-preview-reads-the-version-the-subscription-is-bound-to.test.js`
    - what an add-on would add to the plan
        - is read against the version bound where it holds the add-on and the version on sale does
          not
        - is read against the version bound where the version on sale holds the add-on and it does
          not
        - is read against the version bound when a cancellation is undone
        - names what the version bound holds of it where that is part
    - what an add-on would add while an arrangement grants another plan
        - in a trial, is read against the plan booked: an add-on needed once it ends can be booked
        - waiting on sales, is read against the plan booked: what it holds is refused
- `packages/nest/tests/a-contract-refuses-only-the-covered-add-on-it-adds.test.js`
    - a first contract, with no contract in force
        - refuses an add-on the plan holds every feature of, and writes nothing
        - is refused when asked before the change, as a composition
        - writes an add-on the plan holds every feature of but one
        - writes an add-on that brings quotas only
        - names the other add-on that holds the features
        - names the plan first where the plan and another add-on hold the features together
        - of two that cover each other, refuses the one a browser drops, whichever comes first
          (${order.join(', ')})
    - a successor, beside the contract in force
        - refuses an add-on it adds that the plan covers
        - refuses an add-on it adds that a carried one covers, naming that one
        - refuses an added add-on a carried one covers, even where the order would keep the added
          one
        - asks for the contract in force on the day the new one takes effect
        - continues a covered add-on the contract in force carries › when another add-on is booked
          beside it
        - continues a covered add-on the contract in force carries › when it is itself cancelled and
          keeps its line until the cancellation lands
        - continues a covered add-on the contract in force carries › when another add-on is
          cancelled
        - continues a covered add-on the contract in force carries › when the operator composes the
          contract again in full
        - continues a covered add-on the contract in force carries › when its booking moves to its
          next version
        - continues a covered add-on the contract in force carries › when the plan it moves to
          covers it
        - refuses a plan change whose plan covers an add-on the contract in force does not carry
    - a covered add-on whose cancellation is declared
        - goes into a first contract, and runs to its date there
        - goes into a successor that does not carry it
        - lets no other covered add-on through: only its own cancellation counts
        - still covers another add-on the contract adds, because it runs until its date
        - is never the one of two covering each other that falls, even where the order would drop it
        - lets an added add-on that covers it through, together with it
- `packages/nest/tests/a-covered-add-on-is-not-booked.test.js`
    - an add-on the tenant already holds
        - is refused where the plan holds every feature of it, naming the plan
        - is refused where another add-on running holds it, naming that add-on
        - is refused where the plan and another add-on hold it together, naming both, the plan first
        - is refused where the add-on holding it is cancelled and still running
        - is booked where the add-on that held it has ended
        - is measured against the plan it is booked beside, not one it is handed
        - a second version of an add-on running is refused as booked, not as covered by itself
    - an add-on that overlaps the tenant’s in part
        - is booked where one feature of it is new: the last one decides
        - is booked where nothing of it overlaps
        - of quotas alone is never covered, whatever the plan holds
    - what the store is told of an add-on
        - covered by the plan, it names the plan
        - covered by another add-on running, it names that add-on
        - covered by the two together, it names both, the plan first
        - overlapping in part, it is sold, and the features paid for twice are named
        - with nothing held, it is bookable
        - of quotas alone, it is bookable
        - an add-on cancelled and still running covers it; one that has ended does not
        - a version of the same add-on running does not cover the next one
        - where nothing names the plan, it names the plan by its key, as the booking does
        - asked about nothing, it says nothing
        - is covered exactly where the booking is refused as covered, naming the same
    - its preview
        - blocks a covered add-on with the refusal the booking gives, and names what holds each
          feature
        - warns of an add-on that overlaps in part, and lets it be booked
        - says nothing of an add-on of quotas alone
    - undoing the cancellation of an add-on, which books it again
        - is refused where the plan has come to hold every feature of it
        - is refused where another add-on running holds it
        - goes through where it overlaps in part
        - is not covered by the booking itself
    - an add-on a plan the subscription is set to move to holds
        - is refused where a scheduled change moves it to that plan
        - is refused where a retirement moves it to a replacement that holds it
        - is booked where that plan holds it in part
        - is booked where the subscription ends on the day of the move, which then never lands
        - is refused for not running there first, where it can neither run there nor add anything
        - is shown in the preview with the refusal the booking gives
    - a sign-up choosing add-ons together
        - books, of two that cover each other, the one the browser charges for — in either order
        - books, of two that bring one feature under two names, the one the browser charges for
        - books the larger of two where one holds the other, and says why the smaller is not
        - books none the plan covers, and says so
        - lets one not sold beside the plan cover nothing: the one that is sold is booked
        - lets one the booking refuses cover nothing — ${name}: the one it holds is booked
        - one the catalogue no longer holds is named by its version beside the sentence, not in it
        - lets one the tenant holds already cover nothing: what holds both is named, not it
        - books every one where none covers another
- `packages/nest/tests/a-plan-change-ends-the-add-on-it-includes.test.js`
    - a plan is named alike where a change ends an add-on and where a booking is refused
        - after the change to BUSINESS, booking DMS is refused naming Business, as the change said
          (Example A)
- `packages/nest/tests/a-tenant-clears-a-covered-add-on-by-cancelling-it.test.js`
    - the first contract is refused while the covered add-on runs uncancelled
    - cancelled, the add-on lets the first contract through, billed until the end of its term
    - once the cancellation has landed, a contract written then has no line of it
- `packages/nest/tests/an-offer-sells-no-add-on-the-tenant-already-holds.test.js`
    - an offer is not made with an add-on it already holds
        - where the plan version it binds holds it, naming the plan, and nothing is stored
        - nor priced for a preview
        - where another add-on of the offer holds it, the one the browser leaves out — in either
          order
        - where the plan and another add-on of the offer hold it together, naming both
        - but is made where an add-on overlaps in part
        - and one without add-ons as before
    - an offer is not changed to hold an add-on it already holds
        - and stays as it was
    - an offer is not concluded with an add-on the tenant already holds
        - where an add-on the tenant has running holds it, naming that add-on, and the offer stays
          open
        - but is concluded where the add-on running is the one the offer names
        - and where the add-on running overlaps it in part
        - and where the add-on that held it has ended
        - where it was priced before such an add-on was refused: with that refusal, not as prices
          that changed
        - where it was made before the feature it brings was renamed: 64.00 offered, and nothing
          written
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - SubscriptionBundlePreviewService — previewAdd
        - redundancy (AK-13): feature already in plan → hint + warning
        - redundancy: feature already in another active bundle → hint with bundleKey + warning
- `packages/ui-vue-tenant/tests/component/the-store-shows-what-the-server-says-is-held.test.ts`
    - an add-on the server says is covered
        - offers no booking, and says in words that it is included in the plan
        - names the add-on running that covers it
        - names the plan and the add-on where the two cover it together
        - says so in German, addressing the reader formally
        - waiting on sales on a smaller plan than the one booked, it is still covered
        - covered beats a feature it needs: the reason it cannot be booked is the coverage
    - an add-on the server says overlaps in part
        - is offered, and names the features that would be paid for twice and what holds them
        - says so in German
    - an add-on the server says nothing of the tenant holds
        - is offered, with no reason beside it
        - in a trial granting a larger plan that holds it, it is still offered
    - the plan section
        - hands the store what the server judged, and the store says it
        - asks again once an add-on is booked, because a booking can cover another
        - offers an add-on whose booking ends one running as the server judges it, and leaves the
          ending to its preview

<!-- END proof -->

### SC-BUN-083 — A booking and an offer's conclusion for one tenant are decided one after the other

🔵 _(Superseded on 2026-12-10 by `SC-BUN-086`.)_ 💰 Otherwise a tenant who books an add-on in one tab
while concluding a checkout offer in another could pay twice for what the offer's plan already
holds, or keep an add-on the new contract does not name. An add-on booking, the withdrawal of a
cancellation and the conclusion of a checkout offer take the same lock on the tenant's subscription,
and whichever comes second reads what the first wrote. A conclusion that then finds the add-ons
running otherwise than it weighed them is refused with `CHECKOUT_OFFER_CHANGED`, and nothing is
written (`SC-MKT-032`). A booking or a withdrawal whose subscription or running add-ons moved after
it was decided is decided again, against what now runs (`SC-BUN-075`); where `BOOKING_ATTEMPTS`
decisions in a row each find it moved, it is refused with `SUBSCRIPTION_CHANGED`, and nothing is
written. Two tenants never wait for each other. Where it stops: the add-ons a booking or a
withdrawal holds whole are ended after it lets the lock go, and the add-ons chosen with the plan at
onboarding, a change of plan, and the cancellation or version switch of an add-on take no lock. A
booking written after the conclusion of a contract that begins later is not added to that contract.

_Source:_ #339

### SC-BUN-086 — One tenant's bookings, onboarding choice and offer conclusion are decided in turn

🔵 _(Superseded on 2026-12-10 by `SC-BUN-088`.)_ 💰 Otherwise a tenant who books an add-on in one tab
while concluding a checkout offer in another could pay twice for what the offer's plan already
holds, or keep an add-on the new contract does not name. An add-on booking, the withdrawal of a
cancellation, the add-ons chosen with the plan at onboarding and the conclusion of a checkout offer
take the same lock on the tenant's subscription, and whichever comes second reads what the first
wrote. The add-ons a booking, a withdrawal or an onboarding choice holds whole end on the
transaction it is written on, so whoever comes second finds them ended. A conclusion that then finds
the add-ons running otherwise than it weighed them is refused with `CHECKOUT_OFFER_CHANGED`, and
nothing is written (`SC-MKT-032`). A booking or a withdrawal whose subscription or running add-ons
moved after it was decided is decided again, against what now runs (`SC-BUN-075`); where
`BOOKING_ATTEMPTS` decisions in a row each find it moved, it is refused with `SUBSCRIPTION_CHANGED`,
and nothing is written. The add-ons chosen at onboarding are decided again the same way; where the
subscription is no longer what the activation wrote — another tab concluded an offer, changed the
plan or cancelled in between — none of them is booked, and the activation's warnings say so. Two
tenants never wait for each other. Where it stops: the add-ons a conclusion holds whole end after it
lets the lock go; the activation itself (the plan chosen at onboarding and the add-ons that plan
holds whole), a change of plan, the runs that move or end an add-on on its date, and the
cancellation or version switch of an add-on take no lock. A booking written after the conclusion of
a contract that begins later is not added to that contract.

_Source:_ #339

### SC-BUN-088 — One tenant's bookings, plan changes and offer conclusion are decided in turn

🔵 _(Superseded on 2026-12-11 by `SC-BUN-089`.)_ 💰 Otherwise a tenant who changes the plan in one
tab while booking an add-on in another could go on paying for an add-on the new plan holds whole —
15 a month for DMS beside Business, which includes it — or lose the version of an add-on just taken
that the new plan does not hold whole. An add-on booking, the withdrawal of a cancellation, the
add-ons chosen at onboarding, the conclusion of a checkout offer, a change of plan or of plan
version a tenant asks for — made now or scheduled for later, a version offer taken, or the early
switch to a retirement's replacement — and the activation at onboarding take the same lock on the
tenant's subscription, and whichever comes second reads what the first wrote. Each of them but the
conclusion is written on the transaction that holds the lock, with the ends of the add-ons it holds
whole, each end written only while the add-on still stands on the version and with the switch it was
read on under the lock, so whoever comes second finds them ended. A conclusion that then finds the
add-ons running otherwise than it weighed them is refused with `CHECKOUT_OFFER_CHANGED`, and nothing
is written (`SC-MKT-032`). A booking or a withdrawal whose subscription or running add-ons moved
after it was decided is decided again, against what now runs (`SC-BUN-075`); where
`BOOKING_ATTEMPTS` decisions in a row each find it moved, it is refused with `SUBSCRIPTION_CHANGED`,
and nothing is written. A change of plan or plan version and an activation are decided once, on what
the page showed: where the subscription or the add-ons running moved after the decision, or, for a
change, an add-on it ends moved between the read under the lock and its end, it is refused with
`SUBSCRIPTION_CHANGED`, and nothing of it is written — no plan, no end, no record of an end, and for
an activation no code redeemed. An activation whose add-on moved there stands: that add-on runs on,
the others end, and the activation's warnings name it. Where a store fails while a change or an
activation is written, nothing of it is written either, and the request fails. The add-ons chosen at
onboarding are decided again as a booking is; where the subscription is no longer what the
activation wrote — another tab concluded an offer, changed the plan or cancelled in between — none
of them is booked, and the activation's warnings say so. Two tenants never wait for each other.
Where it stops: the add-ons a conclusion holds whole end after it lets the lock go. The runs that
make a scheduled change or a retirement's move on its date, the runs that move or end an add-on on
its date, and the cancellation or version switch of an add-on take no lock; the first two end the
add-ons the plan holds whole as they find them then (`SC-BUN-084`). The contract of a change or an
activation and the charges it records are written once the lock is let go, and so is the write that
takes a change back where its contract cannot be written (`SC-CHG-025`). A booking written after the
conclusion of a contract that begins later is not added to that contract.

_Source:_ #339

### SC-BUN-089 — A tenant's bookings, plan changes, conclusion and runs on a date are made in turn

🔵 _(Superseded on 2026-12-23 by `SC-BUN-093`.)_ 💰 Otherwise a tenant who changes the plan in one tab
while booking an add-on in another could go on paying for an add-on the new plan holds whole — 15 a
month for DMS beside Business, which includes it — or lose the version of an add-on just taken that
the new plan does not hold whole; and so could a tenant who books while a change it scheduled for
later, or a retirement's move, is made on its date. An add-on booking, the withdrawal of a
cancellation, the add-ons chosen at onboarding, the conclusion of a checkout offer, a change of plan
or of plan version a tenant asks for — made now or scheduled for later, a version offer taken, or
the early switch to a retirement's replacement —, the activation at onboarding, and the runs that
make a scheduled change of plan or a retirement's move on its date take the same lock on the
tenant's subscription, and whichever comes second reads what the first wrote. Each of them but the
conclusion is written on the transaction that holds the lock, with the ends of the add-ons it holds
whole, each end written only while the add-on still stands on the version and with the switch it was
read on under the lock (`SC-BUN-090`), so whoever comes second finds them ended. What each of them
decided on is read again under the lock and compared: the subscription's record, which carries the
whole change it has scheduled — the plan, the rhythm, the plan version and the moment —, the add-ons
running at the moment it is decided for, and the tenant's contracts in force then or beginning
later. A conclusion that then finds the add-ons running otherwise than it weighed them is refused
with `CHECKOUT_OFFER_CHANGED`, and nothing is written (`SC-MKT-033`). A booking or a withdrawal
whose subscription, running add-ons or contracts moved after it was decided is decided again,
against what now runs (`SC-BUN-075`); where `BOOKING_ATTEMPTS` decisions in a row each find it
moved, it is refused with `SUBSCRIPTION_CHANGED`, and nothing is written. A change of plan or plan
version a tenant asks for and an activation are decided once, on what the page showed: where what
they were decided on moved after the decision, or, for a change, an add-on it ends moved between the
read under the lock and its end, it is refused with `SUBSCRIPTION_CHANGED`, and nothing of it is
written — no plan, no end, no record of an end, and for an activation no code redeemed. An
activation whose add-on moved there stands: that add-on runs on, the others end, and the
activation's warnings name it. A run was shown to nobody, so it refuses nobody: where what it was
decided on moved, the change or the move is decided again, at the moment it takes effect, against
what now runs; where `BOOKING_ATTEMPTS` decisions in a row each find it moved, nothing of it is
written, it stays due, its audit entry says `subscription-moved`, and the next run decides it again.
Where an add-on a run ends moved between the read under the lock and its end, nothing of the change
or the move is written, nothing is recorded, and the next run decides it again. A run makes a
scheduled change only as it is still scheduled: one the subscriber scheduled anew or withdrew after
the run found it is not made as found, nothing is recorded, and the next run makes the change
scheduled then. Where a store fails while a change, a move or an activation is written, nothing of
it is written either: the request fails, and a run leaves the change or the move due and logs why.
The add-ons chosen at onboarding are decided again as a booking is; where the subscription is no
longer what the activation wrote — another tab concluded an offer, changed the plan or cancelled in
between — none of them is booked, and the activation's warnings say so. Two tenants never wait for
each other: a run takes each tenant's lock on a transaction of its own, one after the other, and one
tenant that fails leaves the others made. Where it stops: the add-ons a conclusion holds whole end
after it lets the lock go (`SC-MKT-033`), and the runs that move or end an add-on on its date and
the cancellation or version switch of an add-on take no lock. The contract of a change, a move or an
activation and the charges it records are written once the lock is let go, and so is the write that
takes a change or a move back where its contract cannot be written (`SC-CHG-025`, `SC-CHG-026`): a
booking decided in between is decided against the plan that write then takes back, and is not
decided again. A subscription store of the installation's own that leaves the rhythm and the plan
version of the scheduled change off the subscription's record lets a change scheduled anew in only
those, between a run's decision and its lock, be made as the run found it; so does an installation
that binds no subscription usage port, whose run reads nothing of the subscription before it writes.
The tenant's cached entitlements are dropped once a write commits, in the instance that wrote it
(`SC-ENTL-027`). A booking written after the conclusion of a contract that begins later is not added
to that contract.

_Source:_ #339

### SC-BUN-093 — A tenant's bookings, plan changes, conclusion and runs on a date wait for each other

🔵 _(Superseded on 2026-12-24 by `SC-BUN-098`.)_ 💰 Otherwise a tenant who changes the plan in one tab
while booking an add-on in another could go on paying for an add-on the new plan holds whole — 15 a
month for DMS beside Business, which includes it — or lose the version of an add-on just taken that
the new plan does not hold whole; and so could a tenant who books while a change it scheduled for
later, or a retirement's move, is made on its date. An add-on booking, the withdrawal of a
cancellation, the add-ons chosen at onboarding, the conclusion of a checkout offer, a change of plan
or of plan version a tenant asks for — made now or scheduled for later, a version offer taken, or
the early switch to a retirement's replacement —, the activation at onboarding, and the runs that
make a scheduled change of plan or a retirement's move on its date take the same lock on the
tenant's subscription, and whichever comes second reads what the first wrote. Each of them but the
conclusion is written on the transaction that holds the lock, with the ends of the add-ons it holds
whole, each end written only while the add-on still stands on the version and with the switch it was
read on under the lock (`SC-BUN-090`), so whoever comes second finds them ended. What each of them
decided on is read again under the lock and compared: the subscription's record, which carries the
whole change it has scheduled — the plan, the rhythm, the plan version and the moment —, the add-ons
running at the moment it is decided for, and the tenant's contracts in force then or beginning
later. A conclusion that then finds the add-ons running otherwise than it weighed them is refused
with `CHECKOUT_OFFER_CHANGED`, and nothing is written (`SC-MKT-036`). A booking or a withdrawal
whose subscription, running add-ons or contracts moved after it was decided is decided again,
against what now runs (`SC-BUN-075`); where `BOOKING_ATTEMPTS` decisions in a row each find it
moved, it is refused with `SUBSCRIPTION_CHANGED`, and nothing is written. A change of plan or plan
version a tenant asks for and an activation are decided once, on what the page showed: where what
they were decided on moved after the decision, or, for a change, an add-on it ends moved between the
read under the lock and its end, it is refused with `SUBSCRIPTION_CHANGED`, and nothing of it is
written — no plan, no end, no record of an end, and for an activation no code redeemed. An
activation whose add-on moved there stands: that add-on runs on, the others end, and the
activation's warnings name it. A run was shown to nobody, so it refuses nobody: where what it was
decided on moved, the change or the move is decided again, at the moment it takes effect, against
what now runs; where `BOOKING_ATTEMPTS` decisions in a row each find it moved, nothing of it is
written, it stays due, its audit entry says `subscription-moved`, and the next run decides it again.
Where an add-on a run ends moved between the read under the lock and its end, nothing of the change
or the move is written, nothing is recorded, and the next run decides it again. A run makes a
scheduled change only as it is still scheduled: one the subscriber scheduled anew or withdrew after
the run found it is not made as found, nothing is recorded, and the next run makes the change
scheduled then. Where a store fails while a change, a move or an activation is written, nothing of
it is written either: the request fails, and a run leaves the change or the move due and logs why.
The add-ons chosen at onboarding are decided again as a booking is; where the subscription is no
longer what the activation wrote — another tab concluded an offer, changed the plan or cancelled in
between — none of them is booked, and the activation's warnings say so. Two tenants never wait for
each other: a run takes each tenant's lock on a transaction of its own, one after the other, and one
tenant that fails leaves the others made. Where it stops: the add-ons a conclusion holds whole end
after it lets the lock go (`SC-MKT-036`), and the runs that move or end an add-on on its date and
the cancellation or version switch of an add-on take no lock. The contract of a change, a move or an
activation and the charges it records are written once the lock is let go, and so is the write that
takes a change or a move back where its contract cannot be written (`SC-CHG-025`, `SC-CHG-026`): a
booking decided in between is decided against the plan that write then takes back, and is not
decided again. A subscription store of the installation's own that leaves the rhythm and the plan
version of the scheduled change off the subscription's record lets a change scheduled anew in only
those, between a run's decision and its lock, be made as the run found it; so does an installation
that binds no subscription usage port, whose run reads nothing of the subscription before it writes.
The tenant's cached entitlements are dropped once a write commits, in the instance that wrote it
(`SC-ENTL-027`). A booking written after the conclusion of a contract that begins later reads that
contract under the lock and is written into it (`SC-BUN-094`); a cancellation, a version switch or a
run that changes the add-ons beside such a contract is written without the lock, and the contract is
written after it, under the lock.

_Source:_ #339

### SC-BUN-094 — An add-on booked before a contract begins is in that contract from its first day

🔵 _(Superseded on 2026-12-28 by `SC-BUN-108`.)_ 💰 A customer who takes an offer in the trial, 49 a
month from the day the trial ends, and books an add-on at 15 a few days later pays 64 from the first
day of the contract, and nothing before it. Left out of the contract, the add-on would run without
being charged; frozen anew from the catalogue, the contract would lose the discount it was concluded
with. So the contract that begins later is replaced by one that begins and ends on the same days,
holds its lines as they were agreed — price, discount, terms — and names the add-on beside them. Its
tax is decided anew, over all its lines (`SC-PRIC-038`). An add-on the contract names already is not
added a second time.

The booking and that contract are written together, or neither is. What the contract would refuse —
its subscriber, the tax decided for them, an add-on its plan holds whole, one without a price in the
rhythm asked for — refuses the booking, and the preview says so with the same reason. Undoing a
cancellation is written the same way. A cancellation that ends the add-on by the contract's first
day takes its line out, and what a promotion took off it (`SC-PRIC-138`); one that ends it later
leaves the line until then, and a newer version taken replaces the line; each is written first and
the contract after it. The preview quotes no charge for a first period that is over when the
contract begins, since none is made.

An add-on cancelled before the offer is concluded is no part of what the customer agrees to beyond
its end. One that ends by the day the contract begins is not in the contract, nor in its price. One
that ends later is named and charged until then, and the contract does not grant it itself: its
booking does until that day, and nothing does after, whatever the contract is written again for. One
the offer names itself is agreed to by it, whatever became of a booking cancelled before.

A contract replaced before it began was in force on no day: nothing is charged under it, and it is
due no confirmation, nor the mail of one already archived. The contract that replaced it is
confirmed (`SC-AUD-016`).

Where the add-ons moved and the contract was not written — a run moved a booking onto another
version in the trial, or the contract of a cancellation failed —, the account writes it the next
time it is brought up to date, from the contract's own start or, once it has begun, from that
moment. The subscriber agreed to nothing by that, so the contract keeps the date and the terms they
agreed to. Where it stops: a contract that names an add-on without its version, as an application's
own contract source may, is left as it is, since the add-on may be the very booking; a booking it
does not name is not charged. An add-on the contract's plan holds whole is not taken in, and is
charged nothing, unless it adds to a quota. A booking on the replacement of a retired version ahead
of the date it was told is left to the contract of that date.

_Source:_ #339

### SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day

🟢 💰 A customer who takes an offer in the trial, 49 a month from the day the trial ends, and books
an add-on at 15 a few days later pays 64 from the first day of the contract, and nothing before
it. Left out of the contract, the add-on would run without being charged; frozen anew from the
catalogue, the contract would lose the discount it was concluded with. So the contract that begins
later is replaced by one that begins and ends on the same days, holds its lines as they were
agreed — price, discount, terms — and names the add-on beside them. Its tax is decided anew, over
all its lines (`SC-PRIC-038`). An add-on the contract names already is not added a second time.

The booking and that contract are written together, or neither is. What the contract would refuse —
its subscriber, the tax decided for them, an add-on its plan holds whole, one without a price in the
rhythm asked for — refuses the booking, and the preview says so with the same reason. Undoing a
cancellation is written the same way. A cancellation that ends the add-on by the contract's first
day takes its line out, and what a promotion took off it (`SC-PRIC-138`); one that ends it later
leaves the line until then; a cancellation is written first and the contract after it. A newer
version taken replaces the line, and is written together with that contract. The preview quotes no
charge for a first period that is over when the contract begins, since none is made.

An add-on cancelled before the offer is concluded is no part of what the customer agrees to beyond
its end. One that ends by the day the contract begins is not in the contract, nor in its price. One
that ends later is named and charged until then, and the contract does not grant it itself: its
booking does until that day, and nothing does after, whatever the contract is written again for. One
the offer names itself is agreed to by it, whatever became of a booking cancelled before.

A contract replaced before it began was in force on no day: nothing is charged under it, and it is
due no confirmation, nor the mail of one already archived. The contract that replaced it is
confirmed (`SC-AUD-016`).

Where the add-ons moved and the contract was not written — a run moved a booking onto another
version in the trial, or the contract of a cancellation failed —, the account writes it the next
time it is brought up to date, from the contract's own start or, once it has begun, from that
moment. The subscriber agreed to nothing by that, so the contract keeps the date and the terms they
agreed to. Where it stops: a contract that names an add-on without its version, as an application's
own contract source may, is left as it is, since the add-on may be the very booking; a booking it
does not name is not charged. An add-on the contract's plan holds whole is not taken in, and is
charged nothing, unless it adds to a quota. A booking on the replacement of a retired version ahead
of the date it was told is left to the contract of that date.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-booking-between-two-contracts-is-credited-as-shown.test.js`
    - a period that reaches into the next contract is charged, and the add-on it ends is credited,
      as the preview says
    - a period that ends as the next contract begins is under no contract: nothing is charged for
      it, and the preview says so
    - a second booking before the contract begins credits nothing again
- `packages/nest/tests/a-concluded-offer-and-the-add-ons-beside-it.test.js`
    - an add-on running beside an offer that neither names nor holds it
        - cancelled for a later day, is named, and runs to that day
        - cancelled for a later day, is taken out of what the application says the contract grants
    - concluding an offer whose contract takes effect later
        - ${verb} a cancelled add-on that ends ${what}, and says so before
    - the add-ons running, changed while an offer is concluded
        - one cancelled meanwhile for the day the contract takes effect refuses the conclusion,
          whose price counted it
- `packages/nest/tests/a-contract-catches-up-with-its-add-ons.test.js`
    - a run moves the add-on to another version in the trial
        - ${what}: the contract names the new version from its first day, beside what the offer
          agreed
        - ${what}, whose contract cannot be written before it begins: its successor names the
          version, and the first period is charged once
        - a switch scheduled before the offer was concluded: the conclusion names the version
          booked, and the run on its date has the contract name the new one from its first day
        - a retirement and a switch both due, the run of ${first} first: the contract names the
          version switched to, and the first period costs it once
        - a switch scheduled before the offer was concluded, onto a version that holds another
          running add-on whole: that one ends neither with the conclusion nor with the switch, stays
          in the contract and is charged on
    - an add-on booked before a contract that never named it is taken in from now on, and its period
      is charged
    - a switch taken before a retirement’s date waits for its own contract, and the date takes it in
    - a contract that names its add-ons without their versions is left as it is, call after call
    - an add-on whose cancellation the contract followed stays gone once it ended, whatever moves
      the contract next
    - an add-on cancelled before the offer was concluded is granted until its end by its booking,
      and the contract stands
    - an add-on taken in that is cancelled for later leaves the one the offer names, which it holds
    - an add-on is taken in beside a cancelled one that holds it: it runs on past that end
    - an add-on that adds to a quota is taken in, though the plan holds its features
    - a contract that has begun is left alone
        - while the trial lasts
        - once the cancellation of the subscription has landed
        - where the add-on ended since
        - where its plan holds every feature of the add-on, which is charged nothing
    - a cancellation the contract could not follow
        - is taken out before the contract begins
        - is taken out once, beside an add-on of the offer nobody booked: the next run takes no lock
        - is taken out once it has begun, and nothing was charged for it
    - a cancellation for a day after the start, which the contract could not follow
        - is followed before the contract begins, once
        - is followed once it has begun
        - is followed after the add-on ended, and the contract grants it no longer
    - a contract that names an add-on whose earlier booking was cancelled
        - keeps it as agreed where the offer names it again after the booking ended
        - keeps it as agreed where the offer names it while the booking still runs, before and after
          that ends
        - stands as concluded where the application books it anew, which is charged past the end of
          the other
        - keeps it as agreed, in the version a retirement moves that booking to, before and after
          that ends
        - loses it with a booking moved to another version and cancelled, though ${missed} missed
          the contract${what}
        - learns of the end where only a line names it, ${since}, and the booking ends ${what}
        - ${what}, where no offer says so
- `packages/nest/tests/a-contract-is-confirmed.test.js`
    - a contract replaced before it began
        - once its confirmation was archived is not mailed any more, and is said to be due none
        - keeps the confirmation it was sent before, which stays offered
- `packages/nest/tests/a-contract-that-has-not-begun-follows-the-add-ons.test.js`
    - books an add-on: the contract names it from its first day, and it is charged with the plan
    - books an add-on beside a promotion and a code: both stay as agreed and run as long
    - books an add-on by the month beside a year: the line is monthly, the sum in the year of the
      contract
    - books two add-ons in turn: one contract names both, and the two before it are never in force
    - books an add-on the offer names: the contract says so already, and stays the one concluded
    - books on a running subscription whose contract begins later: the contract names it from then
    - books beside a contract concluded with an end: its successor ends then too
    - leaves the contract of another tenant alone
    - names the add-on at the tax rate of the day it is booked, as every line of the contract
    - an add-on cancelled before the contract begins
        - that ends before then has no line and is never charged
        - that ends after then keeps its line, and is charged until its end
        - and taken back has its line again
        - stands where the contract cannot be written, and the next change writes it
    - a bigger add-on that holds one the offer names
        - takes its place where the tenant had it booked, and is the one charged
        - takes its place where nobody has booked it yet
        - and one it does not hold stays beside it, booked or not
        - and one that adds to a quota stays beside it, though its features are held
    - a booking and its contract are one
        - the booking is not made where the contract cannot be written
        - the add-on it would have ended runs on
        - the cancellation stands where taking it back cannot write the contract
    - a booking the contract cannot take in is refused, with nothing written, and the preview says so
        - one nothing refuses is previewed as it is booked
        - without the customer the contract is between
        - where the tax of the customer cannot be decided
        - where the tax of the year the contract opens with cannot be decided, though the first
          month of the add-on can
        - without a price in its rhythm
        - by the year, where the trial is yearly and the contract is by the month
        - where the plan of the contract holds the add-on already
        - where the plan of the contract holds it under the name it had before
    - a newer version taken before the contract begins
        - is the one the contract names
        - is refused with its code where that contract cannot be written, and nothing of it stands
        - is refused as changed where that contract ${what} as it is written, and taken when it is
          asked for again

<!-- END proof -->

### SC-BUN-072 — Booking an add-on ends each add-on it comes to hold whole, and credits its rest

🔵 _(Superseded on 2026-12-10 by `SC-BUN-085`.)_ 💰 A tenant who books an add-on that includes another
they already pay for does not pay for that one twice. A booking, the undoing of an add-on's
cancellation and an add-on chosen at onboarding end every add-on running beside it that the plan,
the add-on booked and the add-ons that stay hold whole, and that was not held whole without it —
cancelled for later or not, whatever its minimum term, the dearer per month weighed first and the
older where two cost the same. An add-on held whole before the booking stays as it was, one the
booking holds only in part stays, and one that adds to a quota never ends. The rest of an ended
add-on is set off against the first charge of the booking, on one invoice: Premium at 25 a month
booked on day 15 of 30 beside DMS at 15 costs 12.50 less 7.50, so 5.00, and a rest greater than that
charge becomes a credit the operator pays out (`SC-PRIC-083`). Undoing a cancellation charges
nothing again, so the rest goes to the account. The booking starts, the add-ons end and the contract
takes effect at one moment, and the contract names each add-on ended. The preview of the booking,
and the tenant's list beside an add-on whose cancellation can still be undone, name each add-on that
ends with what it credits, what is left to pay and what goes to the account; the page names the
add-ons it showed, and a booking or an undoing that would end others by now is refused, and nothing
is written. The add-on booked is itself refused where it is held whole (`SC-BUN-075`), before
anything ends. Where an add-on's cancellation moved or the booking store failed while the add-ons
end, those ended go back and the booking is taken back: it ends at the moment it began, is never
charged and is named in no contract, and the add-on can be booked again; a cancellation that was
undone is declared again as it was. Where the booking cannot be taken back, it stands with every
add-on running. An add-on chosen at onboarding ends the others as far as it can: one that could not
be ended runs on, and the activation's warnings say so. Where the booking store cannot end an add-on
cancelled for later early, it runs to its day and the preview names that day, paid for twice until
then. Nothing is credited where nothing was charged, as in a trial, or where the installation keeps
no account of charges.

_Source:_ #539

### SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing

🟢 💰 A tenant who books an add-on that includes another they already pay for does not pay for that
one twice. A booking, the undoing of an add-on's cancellation and an add-on chosen at onboarding end
every add-on running beside it that the plan, the add-on booked and the add-ons that stay hold
whole, and that was not held whole without it — cancelled for later or not, whatever its minimum
term, the dearer per month weighed first and the older where two cost the same. An add-on held whole
before the booking stays as it was, one the booking holds only in part stays, and one that adds to a
quota never ends. The rest of an ended add-on is set off against the first charge of the booking, on
one invoice: Premium at 25 a month booked on day 15 of 30 beside DMS at 15 costs 12.50 less 7.50, so
5.00, and a rest greater than that charge becomes a credit the operator pays out (`SC-PRIC-083`).
Undoing a cancellation charges nothing again, so the rest goes to the account. The booking starts,
the add-ons end and the contract takes effect at one moment, and the contract names each add-on
ended. The preview of the booking, and the tenant's list beside an add-on whose cancellation can
still be undone, name each add-on that ends with what it credits, what is left to pay and what goes
to the account; the page names the add-ons it showed, and a booking or an undoing that would end
others by now is refused, and nothing is written. The add-on booked is itself refused where it is
held whole (`SC-BUN-075`), before anything ends. The booking, or the undoing, and the ends it makes
are written together: where an add-on's cancellation or version moved, or the booking store failed,
while they end, nothing is written — the add-on is not booked, a cancellation stays as it was, no
add-on ends and no end is recorded — and the tenant is told to look again with
`SUBSCRIPTION_CHANGED`, or the request fails with the store's error. The add-ons chosen at onboarding
are written with their ends in the same way: one whose ends cannot all be written is not booked, the
others chosen are, the activation's warnings name it, and the plan stands; where the store fails,
none of them is booked. Where the booking store cannot end an add-on cancelled for later early, it
runs to its day and the preview names that day, paid for twice until then. Nothing is credited where
nothing was charged, as in a trial, or where the installation keeps no account of charges.

_Source:_ #539 · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-change-ends-the-add-ons-it-includes.test.js`
    - a booking ends the running add-ons it comes to hold whole
        - an add-on the new booking holds whole ends, named against it (Example L)
        - an add-on held twice before the booking, with nothing to do with it, stays
        - one the plan and the booking hold whole together ends, and both are named
        - undoing a cancellation ends what the booking holds whole, never the booking itself
        - an add-on held in part by the booking stays, and so does one that adds to a quota
        - of two the booking holds whole, both end, the dearer first
        - an add-on cancelled for later holds nothing for another: one it would complete the booking
          for stays
        - an add-on only one cancelled for later held before the booking ends with it
        - an add-on holds for another only what it keeps: one that gives DMS up later does not end
          Archive
- `packages/nest/tests/a-booking-ends-the-add-on-it-includes.test.js`
    - the preview of a booking names the add-ons it ends, and what each credits
        - day 15 of 30: DMS ends with 7.50 credited, and 5.00 of the 12.50 is left to pay (Example
          L)
        - an add-on the booked one holds only together with the plan ends, named with both
        - two add-ons end, each with its own credit, and together they pay the booking exactly
        - one cancelled for later ends now where the store can bring it forward, and one held by a
          minimum term too
        - an add-on booked one cent dearer than the credit leaves 0.01 to pay; one cent cheaper
          credits 0.01
    - what a booking leaves running
        - an add-on held whole itself is refused, and nothing ends that it would otherwise end
          (SC-BUN-075)
        - an add-on the booked one holds only in part stays, and the overlap is a warning as before
        - an add-on held whole before the booking, by another that stays, stays as it was
        - an add-on that gives DMS up later holds nothing of it: Archive, which the booking and it
          would hold, stays
        - one that keeps DMS on the version it switches to holds it: Archive ends with the booking
        - an add-on that adds to a quota never ends
        - one cancelled for later that the store cannot bring forward runs on, paid twice to its
          last day, and the booking goes through
        - in a trial, DMS ends and nothing is credited
        - without the journal, DMS ends and nothing is credited
    - the route ends the add-ons the booking holds whole at the moment it starts
        - DMS ends, its end is recorded, the contract names it, and its rest is set off on one
          invoice (Example L)
        - the booking, the end of DMS and its record are written on the transaction that holds the
          lock, before it commits; the contract follows the commit
        - a page that showed the add-ons the booking ends books it
        - a page that showed other add-ons ending is refused, and nothing is written
        - one cancelled for later is ended now, and credited
        - in a trial, DMS ends, nothing is recorded, and no contract is written
        - on a subscription cancelled to the end of the term, DMS ends and is credited, and the
          contract ends with it
        - where the contract cannot be written, the journal writes it with the booking and the end,
          on one invoice
        - a booking another request cancelled first is not written, ends nothing, and the caller is
          told to look again
        - a booking another request removed is not written, ends nothing, and the caller is told to
          look again
        - a booking whose add-on a run moves onto another version as it is ended is not written, and
          the caller is told to look again
        - a booking whose add-on another request moves onto another version once the lock read it,
          before its end, is not written, and the caller is told to look again
        - where the store fails on the second add-on, nothing is written, and the request fails with
          that error
        - a booking that could not end its add-ons is never charged, no contract the journal writes
          names it, and the add-on can be booked again
    - undoing the cancellation of an add-on ends those it holds whole
        - DMS ends, and its rest is credited alone: nothing is charged again
        - where DMS cannot be ended, the cancellation of Premium stands as it was, never declared
          again, and DMS runs on
        - where DMS moved meanwhile, the cancellation of Premium stands as it was, and the caller is
          told to look again
        - the list says, beside the cancelled add-on, what undoing its cancellation ends and credits
        - a cancellation that has landed has nothing to undo, and says nothing
        - a page that showed the add-ons it ends undoes the cancellation
        - a page that showed other add-ons ending is refused, and nothing is written
        - the booking of another subscription is not found, whatever add-ons the page names
- `packages/nest/tests/a-plan-change-ends-the-add-on-it-includes.test.js`
    - an add-on chosen in onboarding ends the add-ons booked before it that it holds whole
        - outside a trial, DMS ends with Premium, its end is recorded and credited on the invoice of
          the activation
        - in a trial, DMS ends with nothing recorded
        - where another request moves DMS onto another version once the lock read it, before its
          end, Premium is not booked, DMS runs on that version, and onboarding says so
        - where the store fails on DMS, nothing chosen is booked, DMS runs on, the plan stands, and
          onboarding says so
- `packages/nest/tests/the-add-ons-chosen-at-onboarding-are-written-together.test.js`
    - the add-ons chosen at onboarding
        - one that holds a running add-on whole is booked, and that one ends with it, recorded
        - in a trial, the add-on it holds ends with nothing recorded
        - several that hold nothing of each other are all booked, in one transaction
        - a running add-on two of them hold whole only together ends with the second
        - one chosen before another that, beside what runs, holds it whole ends as that one starts
        - one whose running add-on moved meanwhile is not booked, ends nothing, and is named; the
          others are booked
        - where the store fails in the middle of the selection, none of it is written
- `packages/nest/tests/the-plan-preview-sees-the-bookings.test.js`
    - an add-on booking that holds another whole, in a real container
        - the preview names the add-on the booking ends
        - the booking ends it at the moment the new add-on starts
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - a booking or the undoing of a cancellation names the add-ons the page said end
        - a booking sends them beside the rhythm, and the preview never does
        - undoing a cancellation sends them where the page named them, and an empty body where it
          did not
- `packages/ui-vue-tenant/tests/component/a-booking-names-the-add-ons-it-ends.test.ts`
    - the booking’s dialog names the add-ons the booking ends
        - names an add-on that ends with what it credits, and what is left to pay (Example L)
        - says what the credit leaves over goes to the account
        - names an add-on that ends with nothing to credit, and no sum
        - names the last day of one cancelled for later that runs on beside it
        - says the ending once, in its lines, and not again among the warnings
        - says nothing of add-ons where the booking touches none, or the server names none
    - the booking names the add-ons its dialog said end
        - sends their ids, for the server to check
        - sends none where the server named none, as a booking did before
        - refused because it ends other add-ons by now, books nothing and shows the booking as it
          now stands
- `packages/ui-vue-tenant/tests/component/the-store-shows-what-the-server-says-is-held.test.ts`
    - the plan section
        - offers an add-on whose booking ends one running as the server judges it, and leaves the
          ending to its preview
- `packages/ui-vue-tenant/tests/component/undoing-a-cancellation-names-the-add-ons-it-ends.test.ts`
    - the question before undoing a cancellation names the add-ons it ends
        - names an add-on that ends with what it credits, all of it to the account, and never a
          booking
        - names an add-on that ends with nothing to credit, and no sum
        - names the last day of one cancelled for later that runs on beside it
        - says nothing of add-ons where undoing it touches none
        - asks as it did where the server names nothing beside it
    - undoing a cancellation names the add-ons its question said end
        - sends their ids, for the server to check, also where it said none
        - refused because it ends other add-ons by now, undoes nothing and asks again with what it
          ends now

<!-- END proof -->

### SC-BUN-021 — An add-on whose own dependencies nothing covers cannot be booked

🔵 _(Superseded on 2026-12-25 by `SC-BUN-099`.)_ If it needs a feature that neither the plan nor
another active booking supplies, it would not work.

_Source:_ `docs/reference/error-codes.md`

### SC-BUN-099 — An add-on that needs a feature nothing brings is refused as its preview says

🔵 _(Superseded on 2026-12-25 by `SC-BUN-100`.)_ A tenant would pay for an add-on that does not work.
What a feature needs is what the catalogue says it requires; it is brought by the plan, by an add-on
running beside it — one cancelled for a later day still brings its own until then — or by the add-on
itself. The preview, the booking and the withdrawal of a cancellation answer a missing one with
`BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED` and name it, and nothing is written: a cancellation stays as
declared. The booking and the withdrawal decide it by what runs when they are written, not by what
ran when the page was loaded.

Add-ons chosen together at onboarding may bring what another of them needs, in whatever order they
were chosen. One that still lacks something is left out and named with that reason, the others are
booked and the plan stands. An offer answers with a code of its own
(`CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED`).

It is asked where an add-on is taken, not of one that runs: neither the end of what brought a
feature nor another plan ends the add-on that needed it, and the offer of a newer version is not
held to what that version needs. Where no catalogue is bound that says what a feature requires,
nothing is refused for it.

_Source:_ `docs/reference/error-codes.md` · #339

### SC-BUN-100 — An add-on needing a feature the tenant would not have is refused as its preview says

🔵 _(Superseded on 2026-12-25 by `SC-BUN-101`.)_ 💰 A tenant would pay for an add-on that does not
work. What a feature needs is what the catalogue says it requires; the tenant has it from the plan
booked, from an add-on running beside it — one cancelled for a later day still brings its own until
then —, from the add-on itself, or because it was agreed for this tenant alone (`SC-SPEC-008`). A
feature that was replaced counts as the one that replaced it, as it is granted. A plan granted for a
trial, a pilot or a wait on sales over the one booked brings nothing here: the add-on is paid for
beyond it.

The preview, the booking and the withdrawal of a cancellation answer a missing one with
`BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED` and name it, and nothing is written: a cancellation stays as
declared. The booking and the withdrawal decide it by the add-ons that run when they are written, not
by those that ran when the page was loaded.

Add-ons chosen together at onboarding may bring what another of them needs, in whatever order they
were chosen. One that still lacks something is left out and named with that reason, the others are
booked and the plan stands. An offer answers with a code of its own
(`CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED`).

It is asked where an add-on is taken, not of one that runs: neither the end of what brought a
feature nor another plan ends the add-on that needed it, and the offer of a newer version is not
held to what that version needs. Where no catalogue is bound that says what a feature requires,
nothing is refused for it.

_Source:_ `docs/reference/error-codes.md` · #339

### SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed

🟢 💰 A tenant would pay for an add-on that does not work. What a feature needs is what the catalogue
says it requires; the tenant has it from the plan booked, from an add-on running beside it — one
cancelled for a later day still brings its own until then —, from the add-on itself, or because it
was agreed for this tenant alone (`SC-SPEC-008`). What counts is what these are granted as:

- A feature that was replaced counts as the ones that replaced it, whether it is held or needed, once
  every one of them has code or was itself replaced by ones that have. Until then it counts itself:
  the code does not say which part of it a successor that is not built yet is to take over.
- A feature the catalogue marks as without code is brought by nothing (`SC-ENTL-003`).
- A plan granted for a trial, a pilot or a wait on sales over the one booked brings nothing here:
  the add-on is paid for beyond it.
- A feature the operator has withdrawn is still brought. It is granted again once the withdrawal is
  lifted, its tenant was told and reads it beside the plan, and whoever concludes meanwhile does so
  knowing, as with an add-on that holds the feature itself (`SC-CAT-018`).

The preview, the booking and the withdrawal of a cancellation answer a missing one with
`BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED` and name it, and nothing is written: a cancellation stays as
declared. The booking and the withdrawal decide it by the add-ons that run when they are written, not
by those that ran when the page was loaded.

Add-ons chosen together at onboarding may bring what another of them needs, in whatever order they
were chosen. One that still lacks something is left out and named with that reason, the others are
booked and the plan stands. An offer answers with a code of its own
(`CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED`).

It is asked where an add-on is taken, not of one that runs: neither the end of what brought a
feature nor another plan ends the add-on that needed it, and the offer of a newer version is not
held to what that version needs. Where no catalogue is bound that says what a feature requires,
nothing is refused for it.

_Source:_ `docs/reference/error-codes.md` · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-add-on-is-booked-only-beside-what-it-needs.test.js`
    - booking an add-on that needs a feature it does not bring
        - ${when}: refused as its preview says, and nothing charged
        - booked where ${where}, and charged 6 for half the month
        - booked where the operator has withdrawn it from an add-on that runs, as it comes back
        - what brought it ends between the decision and the lock: refused, nothing written
        - what each feature needs is read before the lock, on no transaction
    - undoing the cancellation of an add-on that needs a feature it does not bring
        - what brought it has ended: refused, and the cancellation stands
        - what brought it ends between the decision and the lock: refused, and the cancellation
          stands
        - what brought it has ended, and it was agreed for the tenant alone: undone
        - what brings it ${where}: undone
    - the booking and its preview, as their module composes them
        - ask the catalogue bound what each feature needs
        - ask what was agreed for the tenant that books, and for no other
        - ask the entitlements what the features go by today
        - hold no feature to need another where no catalogue is bound
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - SubscriptionBundlePreviewService — previewAdd
        - proration: prorated amount until period end + next-period price
        - YEARLY cycle uses yearlyNet, plan-specific pricing override wins
        - TRIAL: no proration (no paid period yet)
        - the preview quotes no commitment, because a booking makes none
        - the preview quotes a commitment an operator configured
        - the preview quotes a commitment ending on its day in the installation’s zone
        - redundancy (AK-13): feature already in plan → hint + warning
        - redundancy: feature already in another active bundle → hint with bundleKey + warning
        - requires (#35): uncovered dependency → missingRequires + blocker
        - requires: coverage by plan or active bundle → no blocker
        - requires: without CatalogEntryRepository no check (graceful)
        - self-service policy: sales-only bundle → blocker BUNDLE_NOT_SELF_SERVICE
        - blocker: plan-incompatible + already booked
        - unknown bundle version → NotFound
- `packages/nest/tests/the-add-ons-chosen-at-onboarding-are-written-together.test.js`
    - the add-ons chosen at onboarding
        - one that needs what another of them brings is booked with it: ${first}, then ${second}
        - two that need each other are booked together
        - one that needs what an add-on running brings is booked
        - one is booked where what it needs is there under another name or by agreement: ${when}
        - one that needs what nothing brings is left out before the lock and named: ${when}
        - where the one that brings it cannot be written, neither is booked, and each says why

<!-- END proof -->

### SC-BUN-022 — An add-on cannot be booked on a subscription that has already ended

🟢 It would be charged, listed and inert. Reading and cancelling stay open, so somebody whose
subscription has ended can still see what they booked and explain their invoices; what closes is
the till.

_Source:_ #218 · release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-till-closes-with-the-subscription.test.js`
    - once the subscription has ended
        - a bundle cannot be booked
        - nor priced
        - nor reactivated, which is buying it again
        - while pricing a cancellation stays open, because that is tidying up
        - but what was booked can still be read
        - and still cancelled
        - without writing a contract that begins after it ended

<!-- END proof -->

### SC-BUN-023 — Only a published, current version of an add-on can be booked

🔵 _(Superseded on 2026-10-01 by `SC-BUN-035`.)_ A draft, a superseded version and one whose validity
has not started are not on offer.

_Source:_ `docs/reference/error-codes.md`

### SC-BUN-024 — An add-on version somebody has already booked cannot be edited

🟢 Same reason as for a plan version: what was sold does not change underneath the customer.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-bundle-version-has-a-window.integration.test.js`
    - two versions inside the same moment
        - the one whose window opened later wins
        - a version with no window at all loses to one that has a window it is inside
        - a closed window is excluded even when it is the later one
        - a superseded version without a last day does not come back when its successor closes
    - the edges of one window
        - a version is active throughout its last day, and not the next
        - a version is not active before its window opens
        - a bundle with no published version at all answers null, not an error
    - a version read back
        - carries the window it has stored
- `packages/nest/tests/a-price-belongs-to-a-plan-and-a-rhythm.test.js`
    - a bundle the operator retired
        - is not priced, though its version is still live
- `packages/nest/tests/an-operator-counts-past-the-tenant-policy.test.js`
    - an add-on version tenants have booked, behind a tenant policy
        - stays locked against editing
- `packages/nest/tests/bundles-service.test.js`
    - BundlesService — Version lifecycle
        - createBundleDraft creates v1 with baseVersionId=null
        - createBundleDraft throws 422 if a draft already exists
        - updateBundleDraft throws 422 on published version
        - publishBundleVersion classifies diff (feature added = IMPROVEMENT)
        - publishBundleVersion blocks regressive version without forceRegressive
        - publishBundleVersion lets regressive version through with forceRegressive
    - BundlesService — Editability annotation (Pack 2c)
        - listBundleVersions sets isLatestInChain on the highest version
        - publishBundleVersion: without validFrom → 422 BUNDLE_VERSION_VALID_FROM_REQUIRED
        - publishBundleVersion: second version sets previous to supersededAt + auto-succession
          validUntil
        - publishBundleVersion: validFrom must be strictly after predecessor → 422
        - updateBundleDraft allows published-but-future BundleVersion (latest, 0 subs)
        - updateBundleDraft blocks published-but-future validFrom in the past
        - updateBundleDraft blocks validFrom before the predecessor version
        - updateBundleDraft blocks validUntil before validFrom
        - what updateBundleDraft refuses names its days as days
        - updateBundleDraft blocks published-but-future BundleVersion with subscription
        - discardBundleDraft removes draft + throws on published
        - updateBundleDraft blocks published version that is not latest-in-chain

<!-- END proof -->

### SC-BUN-025 — An add-on may be restricted to particular plans

🟢 Where no restriction is stated, every plan may book it.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/bundle-availability.test.js`
    - missingRequiresFor
        - returns uncovered requires sorted + deduplicated
        - empty when all requires are covered
        - empty when the bundle has no requires
    - resolveBundleAvailability
        - bookable when requires covered and features are new
        - missing-requires grays out bundle on uncovered prerequisite
        - covered when all bundle features are already covered (already included)
        - covered beats missing-requires (fully covered bundle never bookable)
        - partial coverage stays bookable (not covered)
        - bundle without features is never covered
    - coverageExcludingSelf
        - plan ∪ features of the other selected bundles, without the bundle itself
        - excludes own features (otherwise every bundle would be trivially covered)
    - isBundleRedundant
        - Y is redundant when C is already covered by Z
        - Z is not redundant — D is not covered elsewhere
        - redundant when the plan already contains the features
        - single selected bundle is not redundant (self-exclusion)
    - selectChargeableBundles
        - mutual coverage Y={C},Z={C} → exactly ONE bundle remains (deterministically Z)
        - input order irrelevant — sorting determines the kept one (z remains)
        - sortOrder controls which bundle is kept
        - 3-cycle of identical bundles → exactly ONE remains
        - chain of proper subsets X⊂Y⊂Z → only the superset Z remains
        - asymmetric Y={C} ⊂ Z={C,D} → Y discarded, Z kept (regression)
        - bundles covered by the plan are discarded
        - disjoint bundles are all kept
        - empty selection → empty result
        - does not mutate the input
- `packages/nest/tests/a-booking-fits-every-plan-ahead.test.js`
    - reinstating a cancelled booking, which books it again
        - is refused where the plan of today cannot carry it
    - the preview of such a booking
        - names every reason an add-on cannot run beside the plan of today, at once
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - an operator publishes a bundle
        - a base price is enough
        - a price only for one plan is enough — that plan can buy it
        - no price anywhere is refused, and the message says why
        - an explicit zero is refused as a zero, not as a missing price
        - a bundle a compatible plan could not buy is refused, naming plan and cycle
        - …and the same bundle restricted to a monthly-only plan publishes
        - a plan override adds the cycle the base price is missing
        - …and an override that nulls a cycle takes that plan’s price away
        - without a plan repository the catalogue cannot be derived, so nothing is claimed
        - an override that removes the price for one plan still publishes
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — addBundleToSubscription
        - a booking commits the tenant to nothing unless somebody says so
        - an operator who wants a commitment still gets one
        - a commitment ends on its day of the month in the installation’s zone
        - minimumTermMonths=0 → null (no minimum term)
        - plan compatibility check: 422 BUNDLE_INCOMPATIBLE_WITH_PLAN on the wrong plan
        - plan compatibility: empty planIds array = all plans allowed
        - idempotency: second booking of the same bundle version → 422 BUNDLE_ALREADY_SUBSCRIBED
        - draft (publishedAt=null) → 422 BUNDLE_VERSION_NOT_PUBLISHED
        - custom defaultMinimumTermMonths from the config token takes effect
- `packages/nest/tests/tenant-subscription-bundles-plan-compat.test.js`
    - add passes the plan KEY (sub.plan) as currentPlanKey, not the planVersion UUID
    - preview passes the plan KEY (sub.plan) as currentPlanKey, not the planVersion UUID

<!-- END proof -->

### SC-BUN-026 — An add-on that is not sold self-service says so and says who to ask

🟢

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/subscription-bundle-preview.test.js`
    - SubscriptionBundlePreviewService — previewAdd
        - proration: prorated amount until period end + next-period price
        - YEARLY cycle uses yearlyNet, plan-specific pricing override wins
        - TRIAL: no proration (no paid period yet)
        - the preview quotes no commitment, because a booking makes none
        - the preview quotes a commitment an operator configured
        - the preview quotes a commitment ending on its day in the installation’s zone
        - redundancy (AK-13): feature already in plan → hint + warning
        - redundancy: feature already in another active bundle → hint with bundleKey + warning
        - requires (#35): uncovered dependency → missingRequires + blocker
        - requires: coverage by plan or active bundle → no blocker
        - requires: without CatalogEntryRepository no check (graceful)
        - self-service policy: sales-only bundle → blocker BUNDLE_NOT_SELF_SERVICE
        - blocker: plan-incompatible + already booked
        - unknown bundle version → NotFound
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — Self-Service-Policy (#37)
        - sales-only bundle throws 422 BUNDLE_NOT_SELF_SERVICE
        - without a policy the bundle stays bookable

<!-- END proof -->

### SC-BUN-027 — The same add-on cannot be booked twice on one subscription

🟢 Not while the first booking is still running.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-booking-outlives-the-request.integration.test.js`
    - what a booking carries
        - a booking with a window keeps every part of it
        - a booking from before those columns keeps null, not an invented window
        - an id nobody booked answers null rather than throwing
        - the list is the subscription’s own, not the neighbour’s
        - a subscription with no bookings lists nothing, rather than everything
    - what counts as active
        - a booking nobody cancelled is active
        - a cancellation still ahead leaves it active
        - a cancellation that has landed ends it
        - the effective date itself is the first moment it is over
        - asking without a moment asks about now
    - undoing a cancellation
        - reactivating clears both dates and the booking is active again
        - cancelling something that is not there says so, rather than doing nothing quietly
        - reactivating something that is not there says so too
    - counting what a catalogue version still owes
        - active bookings of that version are counted, across subscriptions
        - a different version is not counted
        - a booking whose cancellation has landed is not counted
        - a version nobody booked counts zero
- `packages/adapter-prisma/tests/prisma-bundle.repository.test.js`
    - PrismaBundleRepository validity windows
        - validity dates round-trip on create and update
        - the version on sale is resolved with inclusive days and deterministic priority
        - a superseded version without a last day does not come back when its successor closes
        - publishing is internally atomic and applies auto-succession
        - publishing refuses a version somebody else published first
        - publishing reuses a caller transaction instead of nesting one
- `packages/nest/tests/an-add-on-is-booked-once.test.js`
    - a tenant booking an add-on
        - is refused a newer version while a booking of an older one runs
        - is refused it while the older booking is cancelled but has not ended
        - books it once the older booking has ended
        - books a different add-on beside it
    - the preview of that booking
        - says what the booking would say
        - has no word against a different add-on
- `packages/nest/tests/an-offer-is-priced-from-the-catalogue.test.js`
    - where each amount comes from
        - two different add-ons, each at its own price
    - what cannot be priced is refused, not priced at nothing
        - the same add-on twice, in two of its versions
- `packages/nest/tests/checkout-offer-service.test.js`
    - CheckoutOfferService
        - consume refuses an offer naming two versions of one add-on, for that reason
- `packages/nest/tests/subscription-bundle-repo.test.js`
    - SubscriptionBundleRepository — lifecycle
        - add + listBySubscription returns the new booking
        - listActiveBySubscription filters canceled bookings with a past effective date
        - cancel: second call throws
        - countActiveByBundleVersionId counts only non-canceled (or future-effective) bookings
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — addBundleToSubscription
        - a booking commits the tenant to nothing unless somebody says so
        - an operator who wants a commitment still gets one
        - a commitment ends on its day of the month in the installation’s zone
        - minimumTermMonths=0 → null (no minimum term)
        - plan compatibility check: 422 BUNDLE_INCOMPATIBLE_WITH_PLAN on the wrong plan
        - plan compatibility: empty planIds array = all plans allowed
        - idempotency: second booking of the same bundle version → 422 BUNDLE_ALREADY_SUBSCRIBED
        - draft (publishedAt=null) → 422 BUNDLE_VERSION_NOT_PUBLISHED
        - custom defaultMinimumTermMonths from the config token takes effect
- `packages/ui-vue-tenant/tests/component/a-held-add-on-is-not-offered-again.test.ts`
    - the store, while a version of an add-on is held
        - says a newer version of it is booked, and offers no button
        - still says so while the booking is cancelled for a day to come
        - offers it again once the cancellation has taken effect
        - offers a different add-on beside it
        - knows the add-on of a booking whose key the server did not send, from the catalogue

<!-- END proof -->

### SC-BUN-028 — A cancelled booking can be reinstated only before its cancellation takes effect

🟢 Afterwards it is booked again rather than revived.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/subscription-bundle-preview.test.js`
    - SubscriptionBundlePreviewService — previewCancel
        - effectiveAt = period end when minimum term expired
        - minimum term binds beyond period end → effectiveAt + warning
        - a retirement told for the booking lets it go at the period end, with no term to warn of
        - already canceled → blocker
        - foreign subscription → NotFound (no cross-tenant leak)
- `packages/nest/tests/subscription-bundle-repo.test.js`
    - SubscriptionBundleRepository — lifecycle
        - add + listBySubscription returns the new booking
        - listActiveBySubscription filters canceled bookings with a past effective date
        - cancel: second call throws
        - countActiveByBundleVersionId counts only non-canceled (or future-effective) bookings
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — cancelBundleFromSubscription
        - canceledEffectiveAt = currentPeriodEnd when the minimum term has already elapsed
        - canceledEffectiveAt = minimumTermEndsAt when the minimum term is longer than the period
        - the page showed ${what}: ${cancelled ? 'cancelled' : 'refused as changed'}
        - second cancellation → 422 SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED
        - unknown ID → 404
- `packages/nest/tests/the-till-closes-with-the-subscription.test.js`
    - once the subscription has ended
        - a bundle cannot be booked
        - nor priced
        - nor reactivated, which is buying it again
        - while pricing a cancellation stays open, because that is tidying up
        - but what was booked can still be read
        - and still cancelled
        - without writing a contract that begins after it ended

<!-- END proof -->

### SC-BUN-029 — A move to a shorter plan rhythm is refused while a longer add-on is running

🟢 The tenant cancels the add-on first, and the change then goes through. It is refused rather than
converted or ended: ending it early owes the customer the difference, and converting it invents a
price nobody agreed to. The refusal is judged as of the day the change would land, so following
the advice actually works.

_Source:_ #222 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - which cycles a bundle may be sold on
        - every combination, not three of the four
        - ${bundle} bundle on a ${plan} plan is ${allowed ? 'allowed' : 'refused'}
- `packages/nest/tests/a-plan-change-cannot-strand-a-bundle.test.js`
    - moving to a shorter cycle with a longer add-on booked
        - a yearly add-on blocks the move to a monthly plan
        - the blocker names the add-on and the date it runs to, so the tenant can act
        - and says both in either language, not only in the English message
        - the German sentence carries no English cycle word
        - staying on the yearly cycle is not blocked
        - a monthly add-on does not block a monthly plan
        - an add-on with no rhythm of its own follows the plan and blocks nothing
        - no active bookings, nothing to block
        - a consumer without the bundle module is not blocked by bookings it cannot have
        - moving to a LONGER cycle with a monthly add-on is fine
        - where no period is stored, the date is the plan's period end or a longer commitment
        - where its period is over and no renewal has come, the date is the end of the one that runs
    - a plan change, and an add-on told it continues on another version
        - is refused where the version it continues on cannot run beside the target plan, naming
          that version
        - goes through where that version can run beside it
        - a switch the booking took for the end of its term is asked the same way, from its date
        - a switch the booking took lifts no minimum term from the day it can end
        - where it took a switch for after the retirement’s date, asks the switch’s version as well
        - where its switch lands before the retirement’s date, asks the switch’s version and not the
          replacement
        - asks the replacement where the switch lands on the retirement’s date, and not where it
          lands a moment before
        - asks nothing of a version after a date by which the booking ends
        - counts no minimum term while the retirement is ahead, whichever version stands in the way
        - asks nothing of a booking that ends before its version would change
        - asks nothing of a booking whose subscription ends by its date, and asks one that runs past
          it
        - tells a booking under a minimum term to cancel, which the retirement lets it do
        - names the end of its period as well where the version it is on cannot run beside the plan
        - names the day it can end instead once the date has passed and the move is still to come
        - names the day a booking cancelled already ends, which cancelling again cannot move
        - and never tells its holder to cancel it, which the cancel route would refuse
        - asks nothing of a retirement told for a version the booking is no longer on
    - the days a plan change blocked by an add-on names
        - are the last day the add-on runs and the first without it, in the installation’s zone
        - in UTC where the settings name none
        - the day a booking continues on another version is read in that zone too
- `packages/nest/tests/tenant-subscription-bundles-plan-compat.test.js`
    - add passes the plan KEY (sub.plan) as currentPlanKey, not the planVersion UUID
    - preview passes the plan KEY (sub.plan) as currentPlanKey, not the planVersion UUID
- `packages/nest/tests/the-plan-preview-sees-the-bookings.test.js`
    - the plan-change rule reaches the bookings in a real container
        - a yearly add-on blocks a move to monthly when the module is composed normally
        - it asks as of the day the change lands, not today
        - nothing booked, nothing blocked

<!-- END proof -->

### SC-BUN-030 — An add-on price of exactly zero has to be meant

🟢 💰 A deliberately free add-on leaves its price unset. An explicit zero is refused unless the
operator says it is intended, for the same reason it is on a plan.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/catalog-publish-controller.test.js`
    - PlanVersions.publish passes allowZeroPrice through to the service (#63)
    - PlanVersions.publish: allowZeroPrice stays undefined without the DTO flag
    - BundleVersions.publish passes allowZeroPrice through to the service (#63)
    - BundleVersions.publish: allowZeroPrice stays undefined without the DTO flag
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - an operator publishes a bundle
        - a base price is enough
        - a price only for one plan is enough — that plan can buy it
        - no price anywhere is refused, and the message says why
        - an explicit zero is refused as a zero, not as a missing price
        - a bundle a compatible plan could not buy is refused, naming plan and cycle
        - …and the same bundle restricted to a monthly-only plan publishes
        - a plan override adds the cycle the base price is missing
        - …and an override that nulls a cycle takes that plan’s price away
        - without a plan repository the catalogue cannot be derived, so nothing is claimed
        - an override that removes the price for one plan still publishes
- `packages/ui-vue/tests/component/publishing-an-add-on-takes-what-is-typed.test.ts`
    - what has to be confirmed first
        - $price has to be meant

<!-- END proof -->

### SC-BUN-031 — An add-on booked against a plan that has no period yet gets no invented one

🟢 During a trial, or while an enterprise deal is still with sales, there is nothing to align to. The
booking is left without a period and without a commitment rather than being given a made-up one,
and it joins the plan's rhythm once the plan has a paid period. Both ends of a period are written
together or neither: a half-stated period is a state no reader can interpret.

_Source:_ #222 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - a plan with no period at all
        - gives the bundle no period either, rather than an invented one
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - a tenant books a bundle
        - on a running plan it gets a window on the plan’s day
        - during a trial it is booked, and waits for a window rather than inventing one
        - a plan that has no price for it refuses the booking outright
        - …while a plan the override does not touch books it happily

<!-- END proof -->

### SC-BUN-032 — An add-on's key never changes

🟢 Renaming one means creating a new add-on and retiring the old one, because customers are bound to
the old key.

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/bundles-service.test.js`
    - BundlesService — Master operations
        - createBundle creates a new bundle master record
        - createBundle throws 422 on a duplicate bundleKey
        - updateBundle changes label, leaves bundleKey untouched
        - softDeleteBundle is idempotent
        - listBundles filters out soft-deleted
- `packages/nest/tests/every-way-a-tenant-meets-a-bundle.test.js`
    - a key an operator has retired
        - creating the same key again is refused, with the code that says why
        - a key nobody used is still free

<!-- END proof -->

### SC-BUN-033 — An add-on bought after a contract was agreed takes effect immediately

🟢 It used to grant nothing until something re-froze the contract, and where the optional hook was
not configured that never happened — silently.

_Source:_ release 0.14.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/entitlement-service.test.js`
    - EntitlementService — bundles booked after the contract was signed
        - adds features and quotas of a bundle missing from the contract
        - does not count a bundle already frozen into the contract twice
        - skips a bundle already covered by a contract line item
        - does not grant a plannedOnly feature from a later bundle
        - ignores a booking that is already canceled

<!-- END proof -->

### SC-BUN-034 — A cancelled add-on ends on its effective date, whatever contract is in force

🟢 Its features and quotas: until that date the add-on grants what it granted before, counted once;
from that date it grants nothing, and nobody has to write the contract again for that. A contract
written while the cancellation is declared keeps the add-on's line, because the add-on is billed
until then, and leaves it out of the entitlements the contract records.

Where this stops: it relies on the contract being written again when an add-on is cancelled, which
the platform does where `contractFreeze` is configured. An installation that concludes contracts
without it keeps the add-on in whatever entitlements its contract recorded.

_Source:_ #318

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancelled-add-on-ends-on-its-date.test.js`
    - an add-on cancelled under a contract
        - grants what it granted until its effective date, counted once
        - still grants it a moment before the date
        - grants nothing of it from the date on, with no write in between
        - the contract written on cancelling keeps its line and leaves it out of the entitlements
        - an add-on beside it that is not cancelled runs on
        - reinstated before its date, it runs on past it
    - a contract that recorded the add-on in its own entitlements
        - keeps counting a cancelled add-on once
        - a contract frozen beside it leaves the add-on out, and names it
    - a remembered answer and a cancelled add-on
        - an answer computed before the date is not served on it

<!-- END proof -->

### SC-BUN-035 — An add-on is on sale by its dates, in the catalogue and at booking alike

🟢 💰 Which version of an add-on is on sale is decided by its dates, as for a plan (`SC-PLAN-030`):
published, begun, not past its last day, and — once superseded — only within a last day it carries.
A draft, a version whose start is still to come and one whose successor has taken over are not on
offer, and a predecessor stays on offer until the day its successor starts. The public catalogue,
the upsell, the add-on preview, checkout and a booking all read it the same way, so the add-on a
tenant is shown is the one they can book. The dates always apply: no setting leaves them out.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-price-belongs-to-a-plan-and-a-rhythm.test.js`
    - which bundles a tenant may ask the price of
        - a draft is not priced, because it was never on offer
        - a version whose successor has taken over is not priced either
        - a live version among dead ones still answers
- `packages/nest/tests/an-add-on-is-on-sale-by-its-dates.test.js`
    - a tenant booking an add-on
        - takes the predecessor until its successor starts, though it is superseded
        - is refused a version whose start is still to come, and told when it starts
        - says the day it goes on sale is a day, for the page to write as it writes days
        - takes the successor from its first day
        - is refused the predecessor once its successor has taken over
        - is told of a version off sale without a successor only that it is no longer sold
        - is refused a version superseded without a last day
        - is refused a draft
    - the preview of an add-on booking
        - says what the booking would say: the successor is not on sale before June
        - and has no word against the superseded predecessor while its window is open
    - the public catalogue
        - shows the add-on version on sale at the moment it is read
    - the bundle list of the public catalogue
        - lists the add-on version on sale now, not the newest published
    - the upsell
        - offers the add-on version on sale now, not the newest published
- `packages/nest/tests/bundles-service.test.js`
    - BundlesService — Editability annotation (Pack 2c)
        - publishBundleVersion: second version sets previous to supersededAt + auto-succession
          validUntil
- `packages/nest/tests/subscription-bundles-service.test.js`
    - SubscriptionBundlesService — addBundleToSubscription
        - a booking commits the tenant to nothing unless somebody says so
        - an operator who wants a commitment still gets one
        - a commitment ends on its day of the month in the installation’s zone
        - minimumTermMonths=0 → null (no minimum term)
        - plan compatibility check: 422 BUNDLE_INCOMPATIBLE_WITH_PLAN on the wrong plan
        - plan compatibility: empty planIds array = all plans allowed
        - idempotency: second booking of the same bundle version → 422 BUNDLE_ALREADY_SUBSCRIBED
        - draft (publishedAt=null) → 422 BUNDLE_VERSION_NOT_PUBLISHED
        - custom defaultMinimumTermMonths from the config token takes effect

<!-- END proof -->

### SC-BUN-036 — A deleted add-on cannot be booked, whatever its versions' dates say

🟢 Deleting an add-on takes it out of the catalogue with every version, and leaves their dates as
they were, so a version can still be inside its window. A booking and its preview refuse it all the
same, and so does a checkout offer, both when it is made and when it is concluded.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-deleted-add-on-cannot-be-booked.test.js`
    - a tenant booking a version of an add-on
        - books it while the add-on is in the catalogue
        - is refused once the add-on is deleted, though the version is inside its window
        - is refused where the add-on cannot be read at all
    - the preview of that booking
        - says what the booking would say
- `packages/nest/tests/an-offer-is-priced-from-the-catalogue.test.js`
    - what cannot be priced is refused, not priced at nothing
        - an add-on that has been deleted, though its version is on sale
- `packages/nest/tests/checkout-offer-service.test.js`
    - CheckoutOfferService
        - consume blocks an add-on deleted after the offer was made

<!-- END proof -->

### SC-BUN-037 — An add-on cannot be booked where it cannot run on a plan the subscription moves to

🟢 💰 A booking is refused, and its preview says so, where the add-on cannot run on a plan the
subscription is already set to move to: the target of a change it scheduled, from the day that
change lands, and the replacement plan of a retirement it has been told of, from that date for as
long as the subscription is still on the version retired, whatever else is scheduled before it.
Reinstating a cancelled booking books it again: it is refused the same way, and where the add-on
cannot run on the plan of today. A subscription that ends no later than the move never makes it,
and books the add-on.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-booking-fits-every-plan-ahead.test.js`
    - a booking on a subscription set to move to another plan
        - is refused where the plan it moves to does not book the add-on
        - is refused where that plan has no price for it in its rhythm
        - is refused for a yearly add-on where the move is to the monthly rhythm
        - books an add-on the plan it moves to can carry
        - records what booking it agrees to: the terms named and the notice of the plan’s rhythm
        - books it where the subscription ends on the day of the move, which then never lands
        - but not where the subscription ends a day after the move
    - reinstating a cancelled booking, which books it again
        - is refused where the plan it moves to cannot carry the add-on
        - is refused where the plan of today cannot carry it
        - reinstates one both plans can carry
    - the preview of such a booking
        - says what the booking would say
    - the plans a subscription is set to move to
        - are none where nothing is scheduled and no retirement was told
        - are the target of a scheduled change, in its rhythm, from the day it lands
        - are monthly where the change names no rhythm, as the change lands
        - are the replacement of a retirement told, from its date
        - carry the retirement in the rhythm billed at its date, not the one it was told in
        - keep a told retirement where a scheduled change would leave the version first
        - do not ask about a retirement for a subscription that has no id
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the retirements a subscription was told of
        - stay past their date, for as long as the subscription is on the version
        - are none while the notice has reached nobody
- `packages/nest/tests/the-plan-preview-sees-the-bookings.test.js`
    - a booking, and the plans the subscription moves to, in a real container
        - is refused where the plan a scheduled change moves to cannot carry the add-on
        - reinstating a cancelled one is refused against that plan too, and nothing changes

<!-- END proof -->

### SC-BUN-038 — An add-on version is retired only off sale, onto a version of the same add-on on sale

🟢 💰 Retiring an add-on version announces to the bookings on it that they continue on a
replacement: the add-on's version on sale, so each stays the same booking with its term. The
version retired has to be off sale, so nobody books it after the announcement. It rests on the same
terms as a plan version's retirement (`SC-SUB-025`): without them the administration does not offer
it and the server refuses it. A retirement that would reach no booking is refused too.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - retiring an add-on version is offered
        - where add-on announcements are kept and the terms are confirmed: routes and capability
        - while the terms are not confirmed: the routes, but no capability
        - not without ${without}, while plan versions still are
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - what an add-on version may be retired onto
        - one off sale, onto a version of the same add-on on sale, is not refused
        - a version still on sale, a replacement not on sale and one of another add-on are all named
          at once
        - a replacement whose add-on was deleted is not on sale
        - is refused outright where the operator has not confirmed the terms
        - a version is not its own replacement
        - nothing to tell where no booking runs on the version
- `packages/ui-vue/tests/an-operator-retires-an-add-on-version.test.js`
    - where retiring an add-on version is offered
        - on a version no longer on sale, where the platform serves it, and on no other
- `packages/ui-vue/tests/component/an-operator-retires-an-add-on-version.test.ts`
    - retiring an add-on version where the add-on is managed
        - is offered on the version no longer on sale
        - is not offered on the version on sale
        - is not offered where the platform does not serve it
        - says on a version that it was retired, onto which version, and how far that has come
        - says so where the announcements could not be read
        - shows the replacement, its list prices, the dates and whom it misses before anything is
          sent
        - writes the list prices in the currency the installation sells in
        - an add-on with no version on sale says so, and asks for no preview
        - a blocker is said in words, and nothing can be announced
        - announcing asks for the code, names the bookings shown, and says what was sent

<!-- END proof -->

### SC-BUN-039 — An add-on retirement is announced for exactly the bookings the operator was shown

🟢 💰 Before announcing, the operator sees every running booking on the version with the date it would
continue on the replacement, and every booking it would not reach with the reason: its subscription
or the booking has ended, cancelled for a date by then, without a period to count from, or told
already by an earlier announcement of this version, which stands. The announcement names the
bookings shown. Where they are no longer the ones it reaches, it is refused with the preview as it
stands.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - an announcement and the bookings the operator was shown
        - is refused, with the preview as it stands, where they changed meanwhile
        - is refused with every blocker where the preview has any
- `packages/ui-vue/tests/an-operator-retires-an-add-on-version.test.js`
    - the add-on retirement flow
        - announces behind the second factor, naming the replacement and the bookings shown
        - a preview that changed meanwhile replaces the one shown, and says so
- `packages/ui-vue/tests/component/an-operator-retires-an-add-on-version.test.ts`
    - retiring an add-on version where the add-on is managed
        - shows the replacement, its list prices, the dates and whom it misses before anything is
          sent
        - announcing asks for the code, names the bookings shown, and says what was sent

<!-- END proof -->

### SC-BUN-040 — An add-on retirement's date is an end of the booking's own period, three months on

🔵 _(Superseded on 2026-11-01 by `SC-BUN-066`.)_ For each booking, the first end of its own period —
in the rhythm the booking is billed in — that lies at least three calendar months after its notice
reached an administrator of the tenant; a booking without a rhythm or a period of its own counts the
plan's. The last day it may be cancelled without its minimum term is the last whole UTC day before
that date.

_Source:_ #357

### SC-BUN-066 — An add-on retirement's last day to cancel is the installation's day

🟢 💰 For each booking, the first end of its own period — in the rhythm the booking is billed in —
that lies at least three calendar months after its notice reached an administrator of the tenant; a
booking without a rhythm or a period of its own counts the plan's. The last day it may be cancelled
without its minimum term is the last whole day before that date in the installation's zone
(`config/saas.yaml#timeZone`, UTC where the file names none), as for a plan's retirement
(`SC-SUB-046`). A notice keeps the day it named.

_Source:_ #336

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the date an add-on retirement reaches a booking on
        - is the first end of its own monthly period three calendar months after the notice
        - names its last day to cancel in the installation’s zone
        - counts its three months in the installation’s zone
        - and of its own yearly period for a yearly booking
        - a booking billed with the plan ends with the plan’s terms
        - a booking cancelled to end by the date is not reached, one ending a day later is
        - a booking whose subscription ends by the date is not reached
        - a booking whose switch to a newer version lands by the date is not reached, one landing
          after it is
        - names the plan the add-on runs beside at the date, a change landing by then included
        - the preview lists whom it reaches and whom not, and why
    - a notice that has reached nobody yet
        - a notice sent late names the day before its date in the installation’s zone
        - the preview names the last day to cancel in the installation’s zone

<!-- END proof -->

### SC-BUN-041 — Retirements of plan and add-on reach a subscription at most once in twelve months

🟢 💰 A retirement — of a plan version or of an add-on version — that would reach a subscription told
of either within the last twelve months is refused, saying how many of what it reaches that holds
for. A retirement counts from its notice reaching somebody. A notice still waiting holds no
announcement back; when it is finally sent, it waits itself while the subscription was told of
another within the last twelve months, until those are over. `SC-SUB-028` says the same for plan
versions alone. Where this stops: two announcements made at the same moment are not held against
each other, nor an announcement and a run sending a held notice at the same moment; and an
announcement made after a held notice's twelve months are over, before the next run sends it, is
told first, so the held notice waits another twelve months.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - a subscription is reached at most once in twelve months
        - an add-on retirement it was told of counts as well
        - a notice still waiting for somebody to tell holds nothing back
        - a waiting notice goes out only twelve months after the subscription was told of another
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - twelve months between two retirements of one subscription
        - a plan retirement eleven months ago holds an add-on retirement back, counted
        - so does an add-on retirement, exactly twelve months ago too
        - but not one a moment longer ago, nor a notice of another kind
        - a retirement that reached somebody counts from then, though recorded long before
        - a notice still waiting for somebody to tell holds nothing back
        - a waiting notice goes out only twelve months after the subscription was told of another
        - are counted in the installation’s zone
        - a waiting notice counts them in the installation’s zone too
        - and not once it reached somebody a moment over twelve months ago

<!-- END proof -->

### SC-BUN-042 — Every booking an add-on retirement reaches is told, and what it was told is kept

🟢 💰 The announcement and one notice per booking are written together, and then handed to the
application's own messages: the plan the add-on runs beside at the date, both versions side by side
with their prices for that plan in each rhythm, the rhythm the booking is billed in, the date it
continues on the replacement, and the last day it may be cancelled without its minimum term. A
notice the application could not send is sent by the next run. What is recorded is the notice as it
was told (`SC-SUB-023`).

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the announcement of an add-on retirement
        - keeps the announcement and one notice per booking in one transaction, and tells each
        - tells each booking the prices beside its own plan, and what changes at them
        - and beside the plan a retirement it was told of moves it to by the date
        - is written to the audit log as an operator action
        - is refused, and keeps nothing, where another announcement of the version got there first

<!-- END proof -->

### SC-BUN-043 — An add-on retirement waits for its notice to reach the subscriber

🟢 💰 Until its notice has reached at least one administrator of the tenant, an add-on retirement
changes nothing for the booking: nothing is shown beside the add-on, its minimum term still holds,
and its date counts from the notice arriving. A notice the application could not send, or sent to
nobody, is tried again by every run until somebody is told — except while the subscription was told
of another retirement within the last twelve months (`SC-BUN-041`), or while the replacement could
not run beside a plan the booking would meet from its date (`SC-BUN-044`): then it waits. Beside
each retired version, the administration counts the bookings not told yet.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - a notice that has reached nobody yet
        - sets no date: the booking is not pending, and the next run tells it from then
        - a notice sent late names the day before its date in the installation’s zone
        - the preview names the last day to cancel in the installation’s zone
        - is not told once the booking no longer runs to the date
    - a notice that waited, and the plan the add-on runs beside by then
        - is not sent while the replacement could not run beside it, and is once it can
        - is not sent either while a change set meanwhile moves it after the date
    - the quarter-hour run
        - sends the add-on retirement notices an announcement could not, after the plan’s
        - moves the add-on bookings whose date has come, after the plan’s subscriptions

<!-- END proof -->

### SC-BUN-044 — An add-on retirement's replacement has to fit every plan a booking meets from its date

🟢 💰 The announcement is refused while a booking it reaches runs, at its date or after it, beside a
plan the replacement cannot run beside: not allowed there, without a price there in the rhythm the
booking is billed in, or in a longer rhythm than the plan's — the question `SC-BUN-037` asks of a
booking. The plan at the date is the one a change scheduled by then moves the subscription to, or
else the one a retirement of its plan version it was told of moves it to by then; after the date,
every plan the subscription is already set to move to counts. The notice prices both versions for
the plan at the date. The preview counts those bookings. After the announcement, a plan change — the
tenant's own, a plan version's retirement onto another plan, or the early switch to its replacement
— is refused where the version a booking was told it continues on could not run beside the plan it
moves to; a booking that ends by its date is not asked about it. While that date is ahead and the
booking is not cancelled yet, the refusal names that version and its date rather than a day to wait
for, since cancelling it then ends it before the date; past the date, or for a booking cancelled
already, it names the day the booking can end. A notice that waited is sent only while the
replacement can run beside every plan the booking would meet.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-plan-change-cannot-strand-a-bundle.test.js`
    - a plan change, and an add-on told it continues on another version
        - is refused where the version it continues on cannot run beside the target plan, naming
          that version
        - goes through where that version can run beside it
        - a switch the booking took for the end of its term is asked the same way, from its date
        - a switch the booking took lifts no minimum term from the day it can end
        - where it took a switch for after the retirement’s date, asks the switch’s version as well
        - where its switch lands before the retirement’s date, asks the switch’s version and not the
          replacement
        - asks the replacement where the switch lands on the retirement’s date, and not where it
          lands a moment before
        - asks nothing of a version after a date by which the booking ends
        - counts no minimum term while the retirement is ahead, whichever version stands in the way
        - asks nothing of a booking that ends before its version would change
        - asks nothing of a booking whose subscription ends by its date, and asks one that runs past
          it
        - tells a booking under a minimum term to cancel, which the retirement lets it do
        - names the end of its period as well where the version it is on cannot run beside the plan
        - names the day it can end instead once the date has passed and the move is still to come
        - names the day a booking cancelled already ends, which cancelling again cannot move
        - and never tells its holder to cancel it, which the cancel route would refuse
        - asks nothing of a retirement told for a version the booking is no longer on
- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where add-on versions are retired, every plan change asks about the replacements
        - the tenant’s own change, a plan version’s retirement, the early switch, and what a change
          ends
        - and none of them where add-on retirements are not wired
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - the free switch before the date
        - is refused as well where an add-on was told it continues on a version the plan cannot
          carry, naming that version
        - asks nothing of an add-on whose subscription ends by the date it continues from, and asks
          one that runs past it
        - names the day an add-on cancelled already ends, which cancelling again cannot move
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the preview of a retirement
        - a replacement on another plan, and the add-ons the subscriptions hold › but is sent where
          the subscription ends by the date the add-on continues from
        - a replacement on another plan, and the add-ons the subscriptions hold › asks too about the
          version an add-on was told it continues on
        - a replacement on another plan, and the add-ons the subscriptions hold › but not where the
          subscription ends by the date the add-on continues from
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the add-ons of subscriptions that run without a contract
        - are not reached, and the operator is shown them with the reason; a trial’s is
        - are told nothing by a notice still waiting once their contract has ended
    - a notice that waited, and the plan the add-on runs beside by then
        - is not sent while the replacement could not run beside it, and is once it can
        - is not sent either while a change set meanwhile moves it after the date
    - the replacements a plan change asks about
        - are the bookings told of a retirement, each with the version it continues on
        - and none where nothing was told
- `packages/ui-vue/tests/component/an-operator-retires-an-add-on-version.test.ts`
    - retiring an add-on version where the add-on is managed
        - a blocker is said in words, and nothing can be announced

<!-- END proof -->

### SC-BUN-045 — A retirement lets a booking be cancelled without its minimum term until it takes effect

🟢 💰 From the moment its notice reaches the subscriber until its date, a booking on a version being
retired may be cancelled without its minimum term: the cancellation lands at the end of the period
running, and the preview of it says no minimum term holds.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - cancelling a booking a retirement was told of
        - lands at the end of the period running, without the minimum term
        - and with it where no retirement is pending
        - is pending until the date, and no longer from it
    - the tenant’s add-on route and a retirement told
        - cancels without the minimum term while one is pending, asked by the server’s clock
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - SubscriptionBundlePreviewService — previewCancel
        - a retirement told for the booking lets it go at the period end, with no term to warn of

<!-- END proof -->

### SC-BUN-046 — A tenant sees the retirement of an add-on's version beside the add-on

🟢 Where the tenant's add-ons are listed, a booking on a version being retired says when it
continues on which version, what that version costs beside the one it is on at the prices for the
subscription's plan, what changes in its quotas and features, and until when it may be cancelled
without its minimum term. What it says is the notice the subscriber was told, and it says it while
the booking runs to the date: one cancelled to end by then never moves, and says nothing of it.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the tenant’s add-on route and a retirement told
        - lists each booking with the retirement of the version it is on
        - lists no retirement on a booking cancelled to end by its date, and keeps it on one that
          runs past
        - and none where the subscription paying for it ends by the date
- `packages/ui-vue-tenant/tests/component/a-retired-add-on-version-is-announced-beside-the-add-on.test.ts`
    - a retired add-on version, in the add-on store
        - says when the booking moves on, to which version, at what price, and until when it may go
        - sits directly after the booking it is about
        - is not shown where the version booked is not being retired
    - a retired add-on version, on the page of the tenant’s add-ons
        - is said on the booking it is about, in the app’s money where the app gives it
        - guesses no currency where the app gives no formatter
        - is not shown on a booking whose version is not being retired

<!-- END proof -->

### SC-BUN-047 — The operator sees how far each add-on retirement has come

🔵 _(Superseded on 2026-10-04 by `SC-BUN-053`.)_ Beside each retired add-on version, the
administration counts the bookings the retirement reached: on another version since, waiting for
their date, ended by it, not told yet, and overdue — past their date and still on the version.

_Source:_ #357

### SC-BUN-048 — A booking a retirement did not reach is not reinstated on the retired version

🔵 _(Superseded on 2026-12-09 by `SC-BUN-078`.)_ 💰 A cancelled booking on a version being retired
that the announcement did not reach — set to end before it would move — is refused when it is
reinstated while it still runs, and told which version to book from which day: the day it ends, or
the next where it ends during a day, since an add-on is booked once at a time. Where the
subscription ends by that day as well, it is told so; where that version cannot run beside the plan
the subscription is on then, or beside one it is set to move to after it, in any rhythm, it is told
that — neither names a day. Reinstated, it would run on past the date on a version nobody sells.

_Source:_ #357

### SC-BUN-078 — A booking a retirement did not reach is not reinstated on the retired version

🟢 💰 A cancelled booking on a version being retired that the announcement did not reach — set to end
before it would move — is refused when it is reinstated while it still runs, and told which version
to book from which day: the day it ends, or the next where it ends during a day, since an add-on is
booked once at a time. Where the subscription ends by that day as well, it is told so; where that
version cannot run beside the plan the subscription is on then, or beside one it is set to move to
after it, in any rhythm, it is told that; and where the plan and the other add-ons already include
every feature of that version, it is told that (`SC-BUN-076`) — none of the three names a day.
Reinstated, it would run on past the date on a version nobody sells.

_Source:_ #357 · #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-add-on-retirement-whose-replacement-is-held-already.test.js`
    - reinstating a booking the retirement did not reach, whose replacement is held already
        - says it cannot run where it cannot, held or not
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - reinstating a booking of a version being retired
        - is refused where the announcement did not reach it, naming the replacement
        - names the day after where the booking ends during one
        - names the first whole day without the booking in the installation’s zone, as a day
        - says the replacement cannot run beside its plan where it cannot, and names no day
        - asks of the plan the subscription is on when the booking ends
        - names the day where the replacement can be booked in the plan’s rhythm only
        - answers nothing once the cancellation has landed: the booking route says so
        - says the subscription ends by then where it does, and names no day
        - asks what can be booked instead on the day it would name, in the installation’s zone
        - asks the plans the subscription is set to move to after that day
        - is not refused where its notice still waits, and the next run tells it
        - is not refused where it was reached, nor on a version nobody retired
    - the tenant’s add-on route and a retirement told
        - refuses to reinstate what the retirement service refuses, and writes nothing
- `packages/ui-vue-tenant/tests/component/a-retired-add-on-version-is-announced-beside-the-add-on.test.ts`
    - a booking the platform will not reinstate
        - is told why in the reader’s language

<!-- END proof -->

### SC-BUN-049 — A booking continues on the replacement at the date it was told

🔵 _(Superseded on 2026-12-09 by `SC-BUN-080`.)_ 💰 At its date, a booking still on the retired
version continues on the replacement, keeping its period and its term, and is charged from then at
the replacement's price for its plan.

_Source:_ #357

### SC-BUN-080 — A booking continues on the replacement at the date it was told

🟢 💰 At its date, a booking still on the retired version continues on the replacement, keeping its
period and its term, and is charged from then at the replacement's price for its plan — unless the
plan and the other add-ons already include the replacement on that date, where the booking ends
instead (`SC-BUN-113`).

_Source:_ #357 · #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where add-on versions are retired, they also take effect
        - the run that moves bookings at their date is there, and the catalogue asks before it
          deletes an add-on
        - the early switch names a plan that holds the replacement by the name the catalogue gives
          it
        - the retirement reads the plan version a change binds, to ask whether it holds the
          replacement
- `packages/nest/tests/an-add-on-booking-moves-at-its-date.test.js`
    - the move at the date
        - moves each booking onto the replacement, keeping its period, terms and rhythm
        - writes the contract to end where the subscription does
        - moves nothing before the date, and a second run nothing more
        - moves a booking past its date, the run having missed it
        - moves nothing whose notice has reached nobody, however late it is
        - leaves a booking that ends by its date, and one whose subscription does
        - leaves a booking taken off the version between the decision and the lock where it is
        - leaves a booking that moves before every lock to the next run, and says so
        - takes along a booking cancelled for a later day between the decision and the lock
        - moves a booking in a trial, freezes it no contract, and has the journal look at one that
          begins later
        - records the charges the move makes due
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the quarter-hour run
        - moves the add-on bookings whose date has come, after the plan’s subscriptions

<!-- END proof -->

### SC-BUN-050 — A booking's move and its contract are one, and its periods from the date wait for both

🔵 _(Superseded on 2026-12-28 by `SC-BUN-109`.)_ 💰 The move writes a contract whose line for the
booking names the replacement, marked with the retirement; where that contract cannot be written,
the booking goes back onto the version retired, and the next run makes both. A period of the booking
that starts on or after its date is charged only once that contract exists, and then from that line,
however late the move came — unless the booking, or the subscription it belongs to, ended before any
move came: nothing moves it then, and those periods are charged at the version retired, which it ran
on until it ended. A period that starts before the date is charged at the version retired, whenever
it is charged. A booking on a subscription in its trial moves without a contract, which is frozen
when the trial converts. A booking whose notice reached nobody is charged as before.

_Source:_ #357

### SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both

🟢 💰 The move and the contract whose line for the booking names the replacement, marked with the
retirement, are written together, or neither is, and the next run tries again. A period of the
booking that starts on or after its date is charged only once that contract exists, and then from
that line, however late the move came — unless the booking, or the subscription it belongs to, ended
before any move came: nothing moves it then, and those periods are charged at the version retired,
which it ran on until it ended. Where the tenant's contract has run out, the move and those periods
wait for the next one. A period in which the tenant was under no contract at any moment is not
charged (`SC-BUN-092`). One that starts before the date is charged at the version retired, whenever
it is charged. A booking on a subscription in its trial moves without a contract, which is frozen
when the trial converts. A booking whose notice reached nobody is charged as before.

_Source:_ #357, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - an add-on’s move on its date to ${way}, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next run writes the move whole
        - an add-on booked just before the date: the run waits, decides again, and its contract
          names it
        - the move first: an add-on booked waits, is asked again, and joins the contract of the new
          version
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - an add-on’s move on its date to ${way}, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next run writes the move whole
        - an add-on booked just before the date: the run waits, decides again, and its contract
          names it
        - the move first: an add-on booked waits, is asked again, and joins the contract of the new
          version
- `packages/nest/tests/a-late-move-charges-no-time-without-a-contract.test.js`
    - the move of an add-on alone, with none from 20 November to 5 January
        - charges nothing of December, and January at the 8 of its replacement: moved ${when}
- `packages/nest/tests/a-retired-add-on-version-is-charged-to-its-date.test.js`
    - a booking’s period from the date it was told
        - waits while the booking is on the version retired, and is charged at the replacement from
          the move
        - is charged from a move written after it ended, and so is every period in between
        - is not charged from a contract written on the version retired in between
        - a period before the date is charged at the version retired, though charged after the move
        - is charged at the version retired where the booking ended before any move came
        - is charged from the move’s line where the booking ended after a late move
        - and so where the subscription it belongs to ended before any move came
        - waits for nothing in another booking on the version, which the notice did not reach
        - is charged as before where the notice reached nobody: nothing moves it
- `packages/nest/tests/an-add-on-a-change-ends-before-a-late-renewal-is-charged-to-that-day.test.js`
    - ${way} that ends an add-on whose own move is due and cannot be made
        - ${step}: names the month and credits its rest, as without it, and charges both
        - ${step} a month later: names the month before it and the one that waits
        - ${step}, the change refused by the store: the month waits on, and is named again
        - ${step}, the change refused and never made: December costs ${price}, once
- `packages/nest/tests/an-add-on-booking-moves-at-its-date.test.js`
    - what changed since the run read the subscription
        - a cancellation declared since ends the contract the move writes on its date
        - a subscription that ended since leaves the booking where it is, and writes nothing
        - a tenant on another subscription by now leaves the booking where it is
        - a trial converted since gets the contract the move writes
    - a move that cannot be made
        - fails without a party to the contract, audited once though every run fails
        - is audited once between two runs at the same moment
        - is audited by the next run where the first write to the audit log failed
        - asks for the party in the contract it composes, and only there
        - fails for a subscriber the tax adapter supports no treatment for, and says so
        - fails for a subscriber whose invoice address is incomplete, and names the empty fields
        - writes nothing where its contract cannot be written, and the next run makes both
        - goes on with the next booking where the store fails one, and says that the next run tries
          it again
    - a booking that ended before its move came
        - is not moved, and the journal is asked once for the periods it ran on
        - nor where the subscription it belongs to ended since
        - asks nothing where nothing waited: an end by the date, or a trial
        - claims nothing for a booking of a subscription the tenant is no longer on
        - asks the journal again where it could not record them
        - goes on with the next booking where the store fails to read whose it is, and asks again
- `packages/nest/tests/an-add-on-pays-each-day-once.test.js`
    - the day an add-on retirement is told for, the plan moved to another day
        - by the month, it is the plan’s day
        - by the year, it is the end of the plan’s year and not of a year of its own
        - a change still to come moves it from the period after the one it lands in
        - a year that opens in the hour the clocks skip later: the moment its months end, to the
          minute
- `packages/nest/tests/an-add-on-retirements-move-and-its-contract-are-one.test.js`
    - what the months cost once the step of an add-on and its contract are one
        - ${when}: DMS moves, and December costs its replacement
        - ${when}: the run comes twice in one moment, and moves it once
        - ${when}: two add-ons of the tenant move in one run and one millisecond
        - ${when}: Scan ends on the date where Archive holds its next version, and December of it is
          not owed
        - ${when}: Archive cancelled for January before the lock holds nothing: Scan moves in the
          same run
        - ${when}: Archive cancelled once the run has ended Scan leaves it ended
        - ${when}: Archive that ends by the date holds nothing from it
        - nine nights late, Scan was charged for December and is given back whole
        - an add-on that ended before the run came is in no contract, and pays the version it ran on
        - Signing booked in another tab as the run decides: moved in the same run, beside it
    - what the tenant does to the booking around its move
        - cancelled for January before the lock, it moves and keeps its cancellation
        - a switch of its own it took for February stands
        - ended ${when}, it is not moved, and pays the version it ran on
        - ended after the date and booked again, only the booking that runs is in the contract
    - a step that cannot be written leaves nothing of it, and the next run makes it
        - ${what}: the store fails at the ${place}
        - something booked before every attempt: recorded as moved, and made by the next run
        - a replacement without a price beside the plan: it stays due, recorded once with what it
          was refused for
    - what the contract of the step names
        - a code redeemed as the run decides
        - ${what}: the notice the subscriber agreed to, whatever the file names today, so a
          cancellation lands as before
        - an add-on at the price its version has beside the plan, whatever the installation’s own
          source says
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a contract a retirement writes
        - an add-on retirement marks the line of the version it moves a booking onto, and only that
          one

<!-- END proof -->

### SC-BUN-051 — A retirement keeps its promise, and the add-on stays until its bookings have moved

🟢 💰 The move binds the replacement the notice named whatever its sale by then, since moving a
booking books nothing new. While a booking an add-on retirement reached is still to move onto one of
the add-on's versions — waiting for its notice, for its date, or past it — the add-on cannot be
deleted, and the refusal says how many. A booking that has ended holds nothing up.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where add-on versions are retired, they also take effect
        - the run that moves bookings at their date is there, and the catalogue asks before it
          deletes an add-on
        - the early switch names a plan that holds the replacement by the name the catalogue gives
          it
        - the retirement reads the plan version a change binds, to ask whether it holds the
          replacement
- `packages/nest/tests/an-add-on-booking-moves-at-its-date.test.js`
    - the replacement the notice promised
        - is bound at the date though its sale has ended since
        - keeps the add-on from being deleted while bookings still move onto it, counted
        - and so does a notice still waiting for somebody to tell, and a move past its date
        - but not once every booking has moved, or ended by its date
        - nor once a booking past its date has ended before anything moved it
        - nor for a notice that can no longer go out
        - and holds back no other add-on, nor reads its retirements
        - is what the catalogue asks before it deletes an add-on, deleting nothing it is refused
- `packages/nest/tests/an-add-on-retirement-whose-replacement-is-held-already.test.js`
    - a notice to a booking whose plan and add-ons came to hold the replacement
        - keeps the add-on from being deleted, since it still moves once told
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - how far an add-on retirement has come
        - counts a booking ended at its date in place of its move as ended, and one left because
          that could not be decided as overdue, which alone holds the add-on back

<!-- END proof -->

### SC-BUN-052 — The operator sees why an add-on retirement's notice still waits

🔵 _(Superseded on 2026-12-09 by `SC-BUN-077`.)_ Beside each retired add-on version, the
administration says of the bookings not told yet why their notice waits: the retirement no longer
reaches the booking, what it announces would not fit at its date, the subscription was told of
another retirement within the last twelve months, or nothing holds it back and nobody has been
reached yet. Each is counted once, by the first of these that holds it back, and the run that sends
the notices asks the same questions in the same order.

_Source:_ #357

### SC-BUN-077 — The operator sees why an add-on retirement's notice still waits

🟢 Beside each retired add-on version, the administration says of the bookings not told yet why their
notice waits: the retirement no longer reaches the booking, what it announces would not fit at its
date, the plan and the other add-ons already include every feature of the replacement
(`SC-BUN-076`), the subscription was told of another retirement within the last twelve months, or
none of these holds it back and nobody has been reached yet; a notice waiting because the plan at
its date cannot be read is counted there too. Each is counted once, by the first of these that
holds it back, and the run that sends the notices asks the same questions in the same order.

_Source:_ #357 · #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-add-on-retirement-whose-replacement-is-held-already.test.js`
    - a notice to a booking whose plan and add-ons came to hold the replacement
        - waits, and the operator’s list says why
        - is counted by the first reason that holds it back: after one that cannot run, before
          another retirement told
        - is counted among those nobody has been reached for where what the plan holds at the date
          cannot be read
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - how far an add-on retirement has come
        - says why each notice not told yet waits, as the run that sends them would
- `packages/ui-vue/tests/an-operator-retires-a-version.test.js`
    - how a preview reads
        - says every reason a notice waits for, an included replacement too, and the parts add up to
          those not told
        - from a server that does not count an included replacement yet, says the reasons it counts
- `packages/ui-vue/tests/component/an-operator-retires-an-add-on-version.test.ts`
    - an add-on retirement whose replacement the plan and add-ons beside it already include
        - says beside those not told how many wait because the replacement is already included
        - in German
        - from a server that does not count it, says the reasons it counts

<!-- END proof -->

### SC-BUN-053 — The operator sees how far an add-on retirement has come, and what is still to move

🟢 Beside each retired add-on version, the administration counts the bookings the retirement reached:
on another version since; ended — by their date, or since without having moved, told or not, since
nothing moves a booking that has ended; not told yet; waiting for their date; and overdue — past
their date and still running on the version, a move the platform has still to make.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - how far an add-on retirement has come
        - counts its bookings waiting, not told, ended by their date and overdue
        - counts a booking that ended past its date before anything moved it as ended
        - counts a booking ended at its date in place of its move as ended, and one left because
          that could not be decided as overdue, which alone holds the add-on back
        - says why each notice not told yet waits, as the run that sends them would
- `packages/ui-vue/tests/component/an-operator-retires-an-add-on-version.test.ts`
    - retiring an add-on version where the add-on is managed
        - says on a version that it was retired, onto which version, and how far that has come

<!-- END proof -->

### SC-BUN-054 — A booking may switch to the replacement before its date, at no more than it paid

🔵 _(Superseded on 2026-12-28 by `SC-BUN-106`.)_ 💰 Until its date, a booking on an add-on version
being retired may move to the named replacement at once, beside the add-on's notice in the plan
section and on the tenant's add-on page, for the tenant's administrators. The switch keeps the
booking, its period, its terms and its rhythm, and its contract marks the add-on's line as the
move's does, so nothing is left to move at the date (`SC-BUN-050`). Where the replacement costs more
for the plan the add-on runs beside, in the booking's rhythm, the subscription goes on paying what
it paid for the add-on until the date (`SC-BUN-096`); where it costs the same or less, its price
applies from the booking's next period. The switch opens after a trial, for a booking that runs past
the date — one whose cancellation lands after the date may switch, and its cancellation stands,
while one that ends by the date, or whose subscription does, has nothing to move to — and not while
the plan the add-on runs beside, or the rhythm it is billed in, changes before the date: a change
scheduled to land before it, or a retirement told to move the subscription to another plan before
it. A retirement onto another version of the same plan changes neither. The confirmation says what
the switch costs until the date and after it, and that cancelling without the minimum term is no
longer available once switched: that right rests on the booking being on the version retired
(`SC-BUN-045`). A page that named another version than the replacement is refused with the
retirement as it stands, and a switch whose contract cannot be written is put back and refused, so
nothing has changed unless putting it back fails as well, which the server log names.

_Source:_ #357

### SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid

🟢 💰 Until its date, a booking on an add-on version being retired may move to the named replacement
at once, beside the add-on's notice in the plan section and on the tenant's add-on page, for the
tenant's administrators. The switch keeps the booking, its period, its terms and its rhythm, and its
contract marks the add-on's line as the move's does, so nothing is left to move at the date
(`SC-BUN-109`). Where the replacement costs more for the plan the add-on runs beside, in the
booking's rhythm, the subscription goes on paying what it paid for the add-on until the date
(`SC-BUN-096`); where it costs the same or less, its price applies from the booking's next period.
The switch opens after a trial, for a booking that runs past the date — one whose cancellation lands
after the date may switch, and its cancellation stands, while one that ends by the date, or whose
subscription does, has nothing to move to — and not while the plan the add-on runs beside, or the
rhythm it is billed in, changes before the date: a change scheduled to land before it, or a
retirement told to move the subscription to another plan before it. A retirement onto another
version of the same plan changes neither. While a change of the plan, or a move of it, is due and a
run is still to make it, the switch waits for it, whichever version of the plan it leads to; so it
does while a switch of the booking itself is due and not made. One that no run ever makes closes
nothing, and the switch is then priced beside the plan and in the rhythm the subscription keeps.
Where contracts are kept and none is in force, a change of the plan closes it all the same, since
its run makes it without one; a move and a switch of the booking wait for a contract and close
nothing. Nor does it open while the early switch of the plan holds the price of the add-on
(`SC-BUN-116`). The confirmation says what the switch costs until the date and after it, and that
cancelling without the minimum term is no longer available once switched: that right rests on the
booking being on the version retired (`SC-BUN-045`). A page that named another version than the
replacement is refused with the retirement as it stands, and the switch and its contract are written
together or not at all: where one of them cannot be written, the switch is refused and the booking
stays on the version it had.

_Source:_ #357, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - ${way}, for an add-on, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next switch is whole
        - an add-on booked first: the switch waits, is refused as changed, and made again names it
        - the switch first: an add-on booked waits, and joins the contract of the new version
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - ${way}, for an add-on, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next switch is whole
        - an add-on booked first: the switch waits, is refused as changed, and made again names it
        - the switch first: an add-on booked waits, and joins the contract of the new version
- `packages/nest/tests/a-due-change-is-made-where-a-run-is-wired.test.js`
    - since when a tenant’s plan waits, for the steps of an add-on
        - is the day of a change, where a run makes changes
        - is no day of a change the application does not name
        - is no day of a change where nothing makes it
        - is the day of a retirement’s move
        - is no day of a move without a contract to succeed, and that of a change all the same
- `packages/nest/tests/a-newer-add-on-version-is-taken.test.js`
    - the early switch to a retirement’s replacement is recorded too
        - with who took it, the versions and the last day the price is held
- `packages/nest/tests/an-add-on-booking-switches-before-its-date.test.js`
    - the switch before the date
        - moves the booking onto the replacement at once and writes the contract that holds its
          price
        - asks the party about the contract it writes, before the booking moves
        - writes the contract to end where the subscription does
        - holds nothing where the replacement costs no more
        - holds the difference for the plan it runs beside now, as the catalogue prices it
        - lets a booking whose cancellation lands after the date switch, its cancellation standing
        - says what it would cost on the page, and nothing where it is not open
        - prices it in the rhythm the booking is billed in now, which its notice may not name
    - what the switch refuses
        - a booking no retirement waits for: not told, past its date, or switched already
        - a booking whose cancellation has landed
        - a booking whose cancellation lands on the date, which it never runs past
        - a booking whose subscription ends before the date
        - a subscription in its trial
        - a version other than the replacement, answered with the retirement as it stands
        - a booking of another subscription, as a missing one
        - a subscriber without a party to the contract, before anything moves
        - a booking that left the version while the request was decided
        - a replacement that cannot run beside the plan the subscription is on
    - a plan that changes before the date
        - refuses a change of plan landing before the date, naming the add-on and its date
        - names the date as the installation’s day, and says it is a day
        - and a change of rhythm alone, but not a change landing on the date itself
        - is refused the same way where the plan it changes to is one nothing reads any more
        - refuses where a retirement moves it to another plan before the date
        - but not where it moves it to another version of the same plan
    - the cancellation without the minimum term, once switched
        - is over: the retirement no longer waits for the booking
- `packages/nest/tests/an-add-on-switch-and-its-contract-are-one.test.js`
    - ${way}: what the months cost
        - what
        - ${another.label} booked in another tab: refused, and made when it is asked for again
        - at the same price: no entry in the account but the months
        - taken twice at once: made and charged once, the other refused
    - ${way}: a store that fails
        - at the ${place}: refused with its code, nothing written, and made whole when it is asked
          for again
    - ${way}: what moved between its decision and its write
        - ${what}: refused as changed, and made when it is asked for again
        - the subscriber’s country, which decides the rate: refused as changed, then agreed at the
          new rate
    - ${way}: the contract it writes
        - ends with a subscription cancelled for later
        - names each add-on at the price its version has beside the plan, whatever the
          installation’s own source says
        - is refused for another add-on without a price beside the plan, with nothing written
        - is written without an account too
        - is none where the installation keeps none: the booking moves alone
    - the early switch to a replacement, on the date the version is retired
        - leaves the run nothing to move, and February costs the replacement
    - the early switch to a replacement, once the plan changed or the add-on ended meanwhile
        - the plan changed in another tab: refused as changed, the contract of that plan standing
        - the add-on ended: refused as changed, then as having nothing to switch
        - in a trial: refused, with nothing written
- `packages/nest/tests/an-add-on-switch-waits-for-what-is-due-first.test.js`
    - ${way}, with ${due} due ${given}
        - costs ${months.join(' / ')} where the runs come on the day
        - and the same where none has come by the 15th
    - ${way}, while ${due} fails until 10 January
        - stays closed, writes nothing, and costs what it does on the day
    - what no run makes closes nothing: ${what}
        - ${way} is made at once
    - beside a step that never comes, the early switch costs what it does beside the plan they keep
        - what
        - but beside BUSINESS where the move waits only for the contract the switch writes
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the tenant’s add-on route and a retirement told
        - lists beside the retirement what switching now would cost, where it may
        - switches for the tenant’s administrators, and has nothing to switch to where nothing
          retires add-ons
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - switchBundleToReplacement posts the version shown to the booking’s switch, then reloads
- `packages/ui-vue/tests/use-tenant-subscription-bundles.test.js`
    - useTenantSubscriptionBundles
        - switchToReplacement() posts the version shown to the booking’s switch, then reloads
- `packages/ui-vue-tenant/tests/component/a-retired-add-on-version-is-announced-beside-the-add-on.test.ts`
    - the switch beside a retired add-on version
        - says before it is taken what it holds until the day, and what it gives up
        - names the next period where nothing is held, and switches to the version shown
        - names the rhythm the booking is billed in now, where its notice was told in another
        - is not offered where the booking may not switch
        - is written from the plan section, which says it went through
        - is refused in the reader’s language where the plan changes before the date
        - is refused in the reader’s language where the plan and add-ons already include the
          replacement, with the day as the app writes it
        - is refused on the page of the tenant’s add-ons in its words too
        - is written from the page of the tenant’s add-ons too

<!-- END proof -->

### SC-BUN-055 — An early switch to a dearer replacement holds the add-on's price until the date

🔵 _(Superseded on 2026-12-24 by `SC-BUN-096`.)_ 💰 The contract the switch writes names the
replacement at its own price and holds the difference as a discount line until the date the booking
was told. The difference is the one between the two versions' prices for the plan the add-on runs
beside, in the booking's rhythm, as the catalogue prices them at the switch, and it stays as agreed:
a change of plan after the switch prices the add-on anew, and the same difference comes off, up to
what the period costs. The journal takes it off every period of the booking on the replacement that
starts before that date, also where a later contract was written in between; a period that starts on
the date or after it is charged in full, and so is a period in another rhythm than the one it was
agreed in, which only a booking billed in the plan's rhythm can come to.

_Source:_ #357

### SC-BUN-096 — An early switch to a dearer replacement holds the add-on's price until the date

🟢 💰 The contract the switch writes names the replacement at its own price and holds the difference
as a discount line until the date the booking was told. The difference is the one between the two
versions' prices for the plan the add-on runs beside, in the booking's rhythm, as the catalogue
prices them at the switch, and it stays as agreed: a change of plan after the switch prices the
add-on anew, and the same difference comes off: in the share of it that the period is charged of the
price, and after a promotion on the add-on, both together no more than the period costs
(`SC-PRIC-138`). The journal takes it off every period of the booking on the replacement that starts
before that date, also where a later contract was written in between; a period that starts on the
date or after it is charged in full, and so is a period in another rhythm than the one it was agreed
in, which only a booking billed in the plan's rhythm can come to.

_Source:_ #357 · #339 (decided 2026-12-23)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-written-later-names-what-runs-on.test.js`
    - the contract written later
        - a code and the price held of an add-on that share a line › both come off every period they
          run in
        - a code and the price held of an add-on that share a line › a contract written later takes
          off both
- `packages/nest/tests/a-discount-goes-with-what-it-is-on.test.js`
    - whatever is discounted, held, reduced and ended, the account asks what is owed of each item
    - the second month asks what is owed of each item as well, however long the discounts run
- `packages/nest/tests/an-add-on-price-is-held-until-the-date.test.js`
    - the price held after an early switch
        - comes off each period on the replacement that starts before the date, and none after
        - leaves February as it was charged before the switch
        - takes nothing off a period priced at the version left, though charged after the switch
        - holds where a contract written in between carries no hold
        - takes off the difference agreed at the switch where a change of plan prices the add-on
          anew
        - takes off no more than the period costs
        - takes nothing off a later booking of the add-on, which agreed to no hold
        - takes nothing off a period in another rhythm than it was agreed in

<!-- END proof -->

### SC-BUN-056 — Where staying put costs something, a booking is reminded once

🟢 💰 A booking told of its add-on version's retirement is reminded once, 14 days before the date it
was told, where staying put costs it something: the replacement takes a feature away or lowers a
quota, or is dearer for the plan the add-on runs beside at that date in the rhythm the booking is
billed in then — or is not sold in it. Both versions are priced from the catalogue as it stands when
the reminder is sent, for that plan, so a plan changed since the notice decides the price rather
than the one the notice was told for. The reminder goes through the same notice port as the
announcement, says again what the booking was told — priced as it then compares — and what a switch
taken now would cost (`SC-BUN-106`), and is recorded once per booking with whom it went to and how.
A run that did not happen on the day is caught up by the next, until the date. It is not sent where
the booking has switched, where the booking has declared a cancellation or has ended, where its
subscription ends by the date, or where the notice reached nobody; a booking whose subscription is
cancelled to end after the date is reminded, since it can still cancel without its minimum term or
switch. Beside each retired add-on version, the administration counts the bookings reminded.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-add-on-booking-is-reminded-once.test.js`
    - the one reminder of an add-on retirement
        - reminds 14 days before the date, as it was told, with what a switch now would cost
        - reminds nothing before its day, and catches up a run that did not happen until the date
        - reminds no booking whose subscription runs without a contract by now: it is not moved
        - reminds once, however often the run comes
        - reminds nobody where staying put costs nothing: no dearer, nothing taken away
        - reminds where a feature is taken away, whatever the price
        - prices it for the plan the add-on runs beside at the date, not as the notice said
        - prices it beside Pro once ${what} is due and still made: ${isMade}
        - a trial is reminded at the price beside the plan it chose, which its conversion makes
        - judges a booking billed with its plan in the rhythm that plan is billed in at the date
        - leaves alone a booking that switched or has cancelled, and one whose subscription ends by
          the date
        - reminds a booking whose subscription ends after the date, which can still cancel or switch
        - reads each add-on version once a run, however many bookings it judges
        - reminds nobody whose notice reached nobody: there is no date to remind of
        - reminds a trial, which cannot switch before it ends
        - a reminder the application could not send is sent by the next run
        - a reminder that cannot be put together fails for that booking alone
        - reminds a booking whose plan changes to one nothing reads any more, beside the other
        - runs across tenants: the reminder is sent inside the bypass
        - the operator sees how many were reminded: reminders that reached somebody
    - the quarter-hour run and the add-on reminders
        - reminds last, the add-on bookings after the plans, once everything due is made
    - the day of an add-on reminder
        - is counted in the installation’s zone: from midnight in Berlin, 14 days before the day of
          the date

<!-- END proof -->

### SC-BUN-057 — A newer version of a booked add-on is offered beside the booking

🟢 💰 A booking whose add-on has a newer version on sale than the one it is on can read it as an offer
beside the booking, in the plan section and on the tenant's add-on page: both versions side by side
— features, quotas and the price in each rhythm for the plan the subscription is on — with the kind
of offer and when a switch taken now would take effect. The kind follows the plan's rule
(`SC-SUB-040`) against the version booked, with the price in the rhythm the booking is billed in and
in no other: a feature missing or a quota lower takes something away, whatever the price; otherwise
a price higher in that rhythm is more for more; otherwise it is an improvement. The version offered
is the one a booking made now would take, by its window, and only when it is newer than the version
booked. It is offered only where the booking could take it: neither it nor its subscription has
ended, no switch is scheduled for it, the plan the add-on runs beside and that plan's rhythm are not
set to change — by a change scheduled, or by a retirement told to move the subscription to another
plan, but not by one that is due and that nobody makes (`SC-BUN-107`) — the version runs beside that
plan in the booking's rhythm, and the add-on is not kept for special contracts. One that takes
something away is offered only where it would happen: the booking and its subscription still run at
the end of the booking's term, the version is still sold then, and the installation runs the
quarter-hourly steps that make the switch (`SC-BUN-110`). Beside a retirement told for the version
booked (`SC-BUN-046`), the way to the replacement is the early switch, at no more than the booking
paid (`SC-BUN-106`): the replacement itself is not offered, and neither is a version that takes
something away, which would be scheduled into the retirement's way; a newer version that applies at
once stands beside the notice. A booking that ends by the retirement's date is not reached by it,
and is offered as any other; in a trial, the replacement waits for the trial to end, as the early
switch does. Every user of the tenant can read the offer.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-newer-add-on-version-is-offered.test.js`
    - an offer beside a booking
        - shows both versions side by side, priced beside the plan in each rhythm
        - that improves takes effect at once
        - that costs more for more takes effect at once
        - that takes something away takes effect at the end of the booking’s period
        - that takes something away, asked for once the period is over, waits for the end of the one
          that runs
        - names the days around when it takes effect, in the installation’s zone
        - that takes something away waits for a minimum term that outlasts the period
        - that takes something away from a booking billed with the plan waits for the plan’s term
        - that takes something away in a trial waits for the trial to end
        - is made to a booking whose cancellation has not landed
        - is made beside a retirement of the version booked, onto a newer version of the same plan
    - the kind of offer is judged in the rhythm the booking is billed in
        - a monthly booking is offered an improvement where only the yearly price rose
        - a yearly booking is offered more for more by the same version
        - a booking without a rhythm of its own is judged in the plan’s
        - the price is the one for the subscription’s plan, an override included
        - a version the same in the booking’s rhythm and in what it grants is no offer
    - no offer
        - while the booking is on the version on sale
        - for a version whose window has not opened
        - for an add-on that has been deleted
        - for a version that cannot run beside the plan
        - for a version without a price in the booking’s rhythm beside the plan
        - once the subscription’s cancellation has landed
        - once the booking’s cancellation has landed
        - while a switch is scheduled for the booking
        - while a change to another plan is scheduled
        - while a change of rhythm is scheduled
        - while a retirement told moves the subscription to another plan
        - for an add-on kept for special contracts
        - where the store cannot move a booking
        - to a booking of another subscription
        - where the version booked cannot be read
    - a switch that takes something away is offered only where it would happen
        - not to a booking whose cancellation lands by then
        - nor where the subscription ends by then
        - but where the subscription ends after it
        - nor where the version’s last day of sale is the day before
        - but where it is sold on the day it would take effect
        - nor where nothing runs the quarter-hourly steps that make it
        - nor where the store cannot schedule it
        - while an improvement is offered all the same
    - beside a retirement told for the version booked
        - the replacement is left to the early switch
        - nothing that takes something away is offered
        - a newer version that applies at once stands beside the notice
        - a booking that ends by the date is offered the replacement as any other, one ending a
          moment after it is not
        - in a trial, the replacement waits for the trial to end, as the early switch does
        - a retirement of another booking, or of a version the booking has left, holds nothing back
- `packages/ui-vue-tenant/tests/component/a-newer-add-on-version-is-offered-beside-the-add-on.test.ts`
    - a newer add-on version, in the add-on store
        - shows both versions side by side beside the booking, with its kind and when it takes
          effect
        - one that takes something away says the day it would take effect
        - sits beside the booking it is about, after its retirement where one is told
        - is not shown where nothing newer is offered
        - a switch taken for the end of the term is said beside the booking

<!-- END proof -->

### SC-BUN-058 — A newer add-on version is taken by naming it, the way its kind says

🔵 _(Superseded on 2026-12-28 by `SC-BUN-107`.)_ 💰 The tenant's administrator takes the version
offered beside a booking by naming it. An improvement and more for more take effect at once and keep
the booking — its period, its terms, its rhythm and its minimum term. They cost the difference for
the rest of the booking's current period where the new version is dearer in the booking's rhythm,
which the journal records as an add-on change, and nothing where it is not (`SC-PRIC-109`); from the
booking's next period the new price applies. In a trial the booking moves and nothing is charged.
One that takes something away is scheduled for the end of the booking's running term — the later of
the end of the period it is in and its minimum term, never after the subscription ends — and the
booking stays on its version until then. Today's usage is not checked against it, as cancelling the
add-on does not check it either. The switch goes ahead only while the version named is still the one
offered; otherwise nothing changes and the offer as it stands comes back. Where contracts are
frozen, a switch at once writes a successor contract that marks the booking's new line, and one
whose contract cannot be written is put back and refused. The audit trail records who took it.

_Source:_ #357

### SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says

🟢 💰 The tenant's administrator takes the version offered beside a booking by naming it. An
improvement and more for more take effect at once and keep the booking — its period, its terms, its
rhythm and its minimum term. They cost the difference for the rest of the booking's current period
where the new version is dearer in the booking's rhythm, which the journal records as an add-on
change, and nothing where it is not (`SC-PRIC-109`); from the booking's next period the new price
applies. In a trial the booking moves and nothing is charged. One that takes something away is
scheduled for the end of the booking's running term — the later of the end of the period it is in
and its minimum term, never after the subscription ends — and the booking stays on its version until
then. Today's usage is not checked against it, as cancelling the add-on does not check it either.
The switch goes ahead only while the version named is still the one offered; otherwise nothing
changes and the offer as it stands comes back. While a change or a move of the plan is due that the
early switch of an add-on waits for (`SC-BUN-106`), and the plan it leads to, together with the
add-ons that stay, holds every feature of the add-on, no newer version is offered: the add-on ends
with it. One that adds to a quota runs on, and is offered as before. A step that is due and that
nobody makes closes nothing: the version is offered and priced beside the plan the subscriber keeps.
Where contracts are frozen, a switch at once writes a successor contract that marks the booking's
new line, and the booking's move and that contract are written together, or neither is: a store that
fails is answered with `BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN`, and the booking stays on its version.
The audit trail records who took it.

_Source:_ #357, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - ${way}, for an add-on, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next switch is whole
        - an add-on booked first: the switch waits, is refused as changed, and made again names it
        - the switch first: an add-on booked waits, and joins the contract of the new version
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - ${way}, for an add-on, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next switch is whole
        - an add-on booked first: the switch waits, is refused as changed, and made again names it
        - the switch first: an add-on booked waits, and joins the contract of the new version
- `packages/core/tests/a-bundle-booking-row-becomes-a-record.test.js`
    - a bundle booking row becomes a record
        - a switch scheduled for the end of the term is carried over, version and moment
        - a schema without the columns of a scheduled switch reads as none scheduled
- `packages/core/tests/a-charge-row-becomes-a-record.test.js`
    - a charge row becomes a record
        - the difference an add-on switch adds is read back as such
- `packages/nest/tests/a-newer-add-on-version-is-offered.test.js`
    - a newer version beside a change of the plan that is due
        - what
        - is judged by the plan of its day without the change nobody makes
        - asks what becomes of it only once it is due
- `packages/nest/tests/a-newer-add-on-version-is-taken.test.js`
    - an improvement and more for more are taken at once
        - an improvement moves the booking and writes the contract that marks its new line
        - more for more is taken the same way
        - asks the party about the contract it writes, before the booking moves
        - a booking cancelled for later switches, and its cancellation stands
        - writes the contract to end where the subscription does
        - in a trial the booking moves, and nothing is frozen or charged
    - one that takes something away is scheduled for the end of the booking’s term
        - scheduled for the end of its period, and the booking stays on its version
        - with what scheduling it agrees to: the terms named and the notice of the plan’s rhythm,
          now
        - the booking list names the version scheduled, and its moment
        - asks the party about the contract that runs from then
    - the switch goes ahead only while the version shown is still the offer
        - another version named is refused, carrying the offer as it stands
        - the offer it carries names the days of when it takes effect
        - no offer at all is refused the same way, carrying none
        - an offer of another kind than the one shown is refused, carrying the offer as it stands
        - a booking that moved before the switch was written is answered with the offer as it stands
        - a switch scheduled meanwhile is answered the same way
        - a store whose write claims nothing is answered as changed, with nothing written
        - a booking of another subscription reads as not found
        - a tenant with no subscription is told so
        - a tenant the contract freeze cannot name is refused before anything moves
    - POST billing/subscription-bundles/:id/version-offer/accept
        - asks for the tenant administrator
        - names the version shown, and nothing else is needed
        - switches the caller’s own tenant and records who did it
        - a switch at once is recorded as one
        - has no offer to take where tenant billing does not read the bookings
        - a request that names no user is refused before anything is taken
- `packages/nest/tests/an-add-on-switch-and-its-contract-are-one.test.js`
    - ${way}: what the months cost
        - what
        - ${another.label} booked in another tab: refused, and made when it is asked for again
        - at the same price: no entry in the account but the months
        - taken twice at once: made and charged once, the other refused
    - ${way}: a store that fails
        - at the ${place}: refused with its code, nothing written, and made whole when it is asked
          for again
    - ${way}: what moved between its decision and its write
        - ${what}: refused as changed, and made when it is asked for again
        - the subscriber’s country, which decides the rate: refused as changed, then agreed at the
          new rate
    - ${way}: the contract it writes
        - ends with a subscription cancelled for later
        - names each add-on at the price its version has beside the plan, whatever the
          installation’s own source says
        - is refused for another add-on without a price beside the plan, with nothing written
        - is written without an account too
        - is none where the installation keeps none: the booking moves alone
    - a newer version taken, where the offer is another by the time it is written
        - the plan changed in another tab to one that includes the add-on: refused with no offer
        - ended by another add-on that includes it, booked in another tab: refused with no offer,
          the end, its credit and that contract standing
        - the add-on ended: refused with no offer
        - the add-on ended a moment after the switch was asked for: refused with no offer too
        - the add-on moved to the version shown: refused with what is offered now, which is nothing
        - a version published meanwhile: refused with that one
        - the kind shown, now one that takes something away: refused with the offer as it stands
        - no kind named: refused as changed, and asked again scheduled for the end of the period,
          never made at once
        - in a trial: the booking moves alone, with no contract and nothing charged
        - in a trial, with a store that fails: refused with its code, and the booking stays
        - in a trial, with a store that fails when it is asked ${what}: refused with its code, and
          the booking stays
    - a newer version that takes something away, scheduled for the end of the period
        - schedules it, and writes no contract and no charge
        - is made by the run on that day, with its contract
        - the add-on cancelled in another tab for that day: refused with no offer, nothing scheduled
        - another add-on booked in another tab: refused as changed, and scheduled when it is asked
          for again
        - a store that fails at the ${place}: refused with its code, nothing scheduled
        - a store that fails when it is asked for the subscriber: refused with its code, nothing
          scheduled
- `packages/nest/tests/an-add-on-switch-is-charged-the-difference.test.js`
    - a switch at once
        - to a dearer version is charged the difference for the rest of the period, and the new
          price after
        - to a cheaper version is charged nothing more, and nothing is paid back
        - at the start of a period prices that period on the new line, with no difference
        - prices the period it falls in on the line before it, where the journal had not charged it
          yet
        - is charged the difference once, however often the account is brought up to date
        - is charged the difference of the month it was made in where the plan goes over to a year
          before the run
        - is charged half of it for half a February, once the plan moved from the 31st to the 28th
        - charges no difference for a contract written again later without the switch’s mark
- `packages/nest/tests/an-add-on-switch-waits-for-what-is-due-first.test.js`
    - ${way}, with ${due} due ${given}
        - costs ${months.join(' / ')} where the runs come on the day
        - and the same where none has come by the 15th
    - ${way}, while ${due} fails until 10 January
        - stays closed, writes nothing, and costs what it does on the day
    - what no run makes closes nothing: ${what}
        - ${way} is made at once
    - no newer version is offered where the plan and another add-on hold it together, and it ends
      with the move
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a contract a switch to a newer add-on version writes
        - marks the line of the version taken with the booking, the version left and its moment, and
          only that one
        - whose booking the source hands no line for writes nothing
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - acceptBundleVersionOffer posts the version shown to the booking’s offer, then reloads
- `packages/ui-vue/tests/use-tenant-subscription-bundles.test.js`
    - useTenantSubscriptionBundles
        - acceptVersionOffer() posts the version shown to the booking’s offer, then reloads
        - load() reads a switch scheduled for the end of the term as a date
- `packages/ui-vue-tenant/tests/component/a-newer-add-on-version-is-offered-beside-the-add-on.test.ts`
    - taking a newer add-on version
        - an improvement is taken by one click, naming the version shown
        - more for more asks first, and closing the question takes nothing
        - one that takes something away asks first, with the add-on and the date
        - is written from the plan section, which says it went through
        - a switch for the end of the term is said with its date
        - an offer that moved is refused in the reader’s language
        - an offer gone meanwhile leaves the card, says why, and keeps the booking
        - an offer gone meanwhile leaves the card on the page of the tenant’s add-ons too
        - is written from the page of the tenant’s add-ons too

<!-- END proof -->

### SC-BUN-059 — A switch taken for the end of a booking's term is made at that moment

🔵 _(Superseded on 2026-12-09 by `SC-BUN-081`.)_ 💰 The quarter-hourly run makes every switch whose
moment has come: it moves the booking onto the version taken, keeps its period, terms and rhythm,
writes the contract that marks the booking's new line, and records the switch in the audit trail. A
run that did not happen is caught up by the next. Until the switch is made, the journal charges no
period of the booking that starts from that moment, and once it is, it prices those periods from the
new line however late the run came. A booking that has ended by the time the run comes — by the
moment, or after it where the run came late — or whose subscription has, never reaches the new
version: its switch is cleared, and it is charged at the version it ran on. A switch whose contract
cannot be written is put back, recorded once as failed, and tried again by the next run. A booking a
retirement moved meanwhile is switched from the version it is on, as a subscription's scheduled
change is carried along (`SC-SUB-031`), and an add-on retirement does not reach a booking whose
switch lands by its date. The two columns that hold a switch are both set or both empty, and the
migration that adds them changes nothing when it runs a second time.

_Source:_ #357

### SC-BUN-081 — A switch taken for the end of a booking's term is made at that moment

🔵 _(Superseded on 2026-12-28 by `SC-BUN-110`.)_ 💰 The quarter-hourly run makes every switch whose
moment has come — unless the plan and the other add-ons already include the version taken on that
day, where the booking ends instead (`SC-BUN-095`): it moves the booking onto the version taken,
keeps its period, terms and rhythm, writes the contract that marks the booking's new line, and
records the switch in the audit trail. A run that did not happen is caught up by the next. Until the
switch is made, the journal charges no period of the booking that starts from that moment, and once
it is, it prices those periods from the new line however late the run came. A booking that has ended
by the time the run comes — by the moment, or after it where the run came late — or whose
subscription has, never reaches the new version: its switch is cleared, and it is charged at the
version it ran on. A switch whose contract cannot be written is put back, recorded once as failed,
and tried again by the next run. A booking a retirement moved meanwhile is switched from the version
it is on, as a subscription's scheduled change is carried along (`SC-SUB-060`), and an add-on
retirement does not reach a booking whose switch lands by its date. The two columns that hold a
switch are both set or both empty, and the migration that adds them changes nothing when it runs a
second time.

_Source:_ #357 · #539

### SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment

🟢 💰 The quarter-hourly run makes every switch whose moment has come — unless the plan and the other
add-ons already include the version taken on that day, where the booking ends instead
(`SC-BUN-113`): it moves the booking onto the version taken, keeps its period, terms and rhythm,
writes the contract that marks the booking's new line, and records the switch in the audit trail. A
run that did not happen is caught up by the next. Until the switch is made, the journal charges no
period of the booking that starts from that moment, and once it is, it prices those periods from the
new line however late the run came. A booking that has ended by the time the run comes — by the
moment, or after it where the run came late — or whose subscription has, never reaches the new
version: its switch is cleared, and it is charged at the version it ran on. A switch and its
contract are written together: where the contract cannot be written, the booking stays on its
version with the switch still scheduled, recorded once as failed, and the next run tries again. The
contract records what the tenant agreed to when they scheduled the switch, and otherwise keeps what
the contract before it recorded. A retirement's move of the booking that is due by the switch's
moment is made first, and where it cannot be made the switch stays due, so no period in between is
left uncharged; a switch due before such a move is made before it. A switch waits for a step of the
plan due by its moment (`SC-CHG-055`). A booking a retirement moved meanwhile is switched from the
version it is on, as a subscription's scheduled change is carried along (`SC-SUB-060`), and an
add-on retirement does not reach a booking whose switch lands by its date. The two columns that hold
a switch are both set or both empty, and the migration that adds them changes nothing when it runs a
second time.

_Source:_ #357 · #539 · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - an add-on’s move on its date to ${way}, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next run writes the move whole
        - an add-on booked just before the date: the run waits, decides again, and its contract
          names it
        - the move first: an add-on booked waits, is asked again, and joins the contract of the new
          version
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - an add-on’s move on its date to ${way}, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next run writes the move whole
        - an add-on booked just before the date: the run waits, decides again, and its contract
          names it
        - the move first: an add-on booked waits, is asked again, and joins the contract of the new
          version
- `packages/nest/tests/a-late-run-writes-what-a-daily-run-wrote.test.js`
    - an add-on that ended before the run that makes switches made the one it had scheduled
        - ${first} back first: a renewal charges the version it ran on, on time or late
- `packages/nest/tests/a-switch-taken-for-a-term-end-is-made.test.js`
    - a switch whose moment has come
        - moves the booking, writes the contract that marks it, clears the schedule and records it
        - is not made a moment before
        - is made by a later run where the one on the day did not happen, marked with its moment
        - is made once: the next run finds nothing due
        - writes the contract to end where the subscription does
        - in a trial moves the booking, freezes nothing, and has the journal look at a contract that
          begins later
        - carries along a booking a retirement moved meanwhile, from the version it is on
        - is made within the RLS bypass, as the run serves every tenant
    - a switch that never comes
        - is cleared where the booking ends by its moment, and the booking stays on its version
        - is cleared where the subscription ends by its moment
        - is cleared where the booking ended after its moment, before a run came
        - but is made where the booking ends after the run
        - is only cleared where the booking is on the version taken already
    - a booking that ran past its moment and ended before a run came
        - has the journal asked once for the periods it ran on, before its switch is cleared
        - keeps its switch where the journal could not record them, and the next run asks again
        - goes on with the next booking where the store fails to read whose it is, and asks again
        - asks nothing where nothing waited: an end by its moment, or a trial
        - is cleared, and nothing asked, where the tenant is on another subscription now
    - a switch the run cannot make
        - for want of a party is left as it is, recorded once, and tried again by the next run
        - is recorded once between two runs at the same moment
        - is recorded by the next run where the first write to the audit log failed
        - for a subscriber whose invoice address is incomplete is left as it is, and the failure
          names the empty fields
        - whose contract cannot be written is not made: nothing of it is written, and nothing
          charged
        - leaves a booking that moved before the lock as it is, its switch included
        - leaves a booking whose subscription ended since the run listed it to the next run
        - does nothing where the store cannot carry a switch, and says so at start-up
- `packages/nest/tests/an-add-on-a-change-ends-before-a-late-renewal-is-charged-to-that-day.test.js`
    - ${way} that ends an add-on whose own move is due and cannot be made
        - ${step}: names the month and credits its rest, as without it, and charges both
        - ${step} a month later: names the month before it and the one that waits
        - ${step}, the change refused by the store: the month waits on, and is named again
        - ${step}, the change refused and never made: December costs ${price}, once
- `packages/nest/tests/an-add-on-booking-is-reminded-once.test.js`
    - the quarter-hour run and the add-on reminders
        - reminds last, the add-on bookings after the plans, once everything due is made
- `packages/nest/tests/an-add-on-switch-at-the-end-of-its-term-and-its-contract-are-one.test.js`
    - what the months cost once the switch of an add-on and its contract are one
        - ${when}: DMS is switched, and December costs the version taken
        - ${when}: the run comes twice in one moment, and switches it once
        - ${when}: two add-ons of the tenant are switched in one run and one millisecond
        - ${when}: Scan ends on the day where Archive holds the version taken, and nothing stays
          scheduled
        - ${when}: Archive cancelled for January before the lock holds nothing: Scan is switched in
          the same run
        - ${when}: Archive cancelled once the run has ended Scan leaves it ended
        - an add-on that ended before the run came is in no contract, and pays the version it ran on
        - Signing booked in another tab as the run decides: switched in the same run, beside it
    - what the tenant does to the booking around its switch
        - cancelled for January before the lock, it is switched and keeps its cancellation
        - scheduled ${what} before the lock: the booking stands as it was left
        - ended ${when}, it is not switched, pays the version it ran on, and nothing stays scheduled
        - ended as the run decides, it is left to the next run, which clears its switch
        - ended after the day and booked again, only the booking that runs is in the contract
    - a switch that cannot be written leaves nothing of it, and the next run makes it
        - ${what}: the store fails at the ${place}
        - the store fails for one booking: the run switches the other
        - the store fails to clear the switch of a booking that ended: the next run clears it
        - something booked before every attempt: recorded as moved, and made by the next run
        - a version without a price beside the plan: it stays due, recorded once with what it was
          refused for
    - what the contract of the switch agrees to
        - ${step}: ${what}, so a cancellation lands on that notice
        - a code redeemed as the run decides
    - a switch beside the retirement of the version it leaves
        - each made on its day
        - ${when}: December costs the replacement, January the version taken
        - a move that cannot be made keeps the switch due, and the next run makes both
        - retired for a later day than its switch, it is switched first, however late both runs
        - switched for a day before its retirement and neither run came: a version its tenant asks
          for has the switch made, and nothing is left to move
    - a retirement and the tenant’s own switch both due, made late as on time
        - ${what} (${when})
        - a switch that cannot be made keeps the later move waiting, recorded once, and every month
          is charged once it can
        - an add-on paid by the year costs each year what it ran on (${when})
- `packages/nest/tests/an-add-on-switch-is-charged-the-difference.test.js`
    - a switch taken for the end of the term
        - charges no period from its moment until the switch is made
        - prices the period from its moment on the new line, however late the run came
        - prices it so while the run has moved the booking and not yet cleared the schedule
        - charges the difference from a moment inside a period, where the new version is dearer
        - charges a booking that ended before the switch was made at the version it ran on
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - the date an add-on retirement reaches a booking on
        - a booking whose switch to a newer version lands by the date is not reached, one landing
          after it is
- `packages/nest/tests/the-notices-are-wired-where-tenants-are-served.test.js`
    - where versions are retired, the run of the switches is given the moves a booking owes first
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a booking's scheduled switch holds its version and its moment together
        - one without the other is refused by the constraint, both or neither are not, on the
          reference schema
        - and on a database that gained the columns from the migration, with the constraints after
          it

<!-- END proof -->

### SC-BUN-060 — A subscriber is told once of each newer add-on version offered to a booking

🟢 Where the application turns version notices on, the administrators of a tenant hear of a newer
version of a booked add-on once, through the application's own messages, as for a plan
(`SC-SUB-022`): when the offer appears beside the booking (`SC-BUN-057`), not when the version is
published. The notice carries what the offer shows. Each newer version is told once per booking — a
subscription holds one booking of an add-on — and recorded as every notice is (`SC-SUB-023`); a
notice the application could not send is tried again by the next run.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-subscriber-is-told-of-a-newer-add-on-version.test.js`
    - a newer add-on version offered to a booking
        - is told with the offer, and the record keeps to whom and how
        - is not told again by the next run
        - is told of each newer version it is offered, once each
        - whose window has not opened is told once it opens, not when it is published
        - is not told while the booking could not take it, and is told once it could
        - is asked for only among bookings on older versions of the add-on
        - is told to every booking it is offered to, each with its own tenant
        - is not told to a booking that has ended
        - that the application could not send is tried again by the next run
        - is read and written across tenants inside the RLS bypass
    - turning add-on version notices on
        - is refused over a booking store that cannot list a version’s bookings
        - is refused over a usage port that cannot read subscriptions by id
        - starts over ports that have both
- `packages/nest/tests/an-add-on-booking-is-reminded-once.test.js`
    - the quarter-hour run and the add-on reminders
        - reminds last, the add-on bookings after the plans, once everything due is made

<!-- END proof -->

### SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced

🟢 💰 A version of an add-on every feature of which the subscription's plan holds together with its
other running add-ons would bring its tenant nothing but a second charge. Such a version is not
offered beside the booking (`SC-BUN-057`), and no notice tells of it; an offer shown earlier and
taken once the version has come to be held is refused as changed, with no offer left
(`SC-BUN-107`); and the early switch to a retirement's replacement that is held by then is refused,
naming what includes it (`SC-BUN-106`). Held is the question a booking is refused by
(`SC-BUN-075`), asked of the plan on the day the version would take effect — the plan a change
scheduled by then, or a retirement before then, moves the subscription onto, and in a trial the
plan booked — and of the other add-ons not cancelled; the booking of the same add-on is not one of
them. A version held only in part is offered as before, and one that grants no feature, whatever it
adds to a quota, is never held. An operator retiring an add-on version sees the bookings whose
replacement is held counted as something that stops the announcement
(`BUNDLE_RETIREMENT_REPLACEMENT_COVERED`), beside and apart from those the replacement cannot run
for; a booking both are true of counts with the latter. Undoing the cancellation of a booking a
retirement did not reach says that the plan and the add-ons already include the replacement, rather
than pointing to it (`SC-BUN-078`). Where a plan version cannot be read, nothing fails for the
others: that booking is not offered the version and is not counted, its notice waits, and the log
says so once per run. Where a change ends the add-ons it includes (`SC-CHG-054`), a running booking
is weighed by the version it runs on when the change takes effect: the one a switch of its own, or
its version's retirement, moves it onto by then.

_Source:_ #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-newer-add-on-version-is-offered.test.js`
    - a newer version the plan and the other add-ons already hold whole
        - is not offered beside a plan that holds every feature of it
        - is not offered where the plan and another add-on running hold it together
        - is offered where they hold only part of it
        - is offered where the add-on that holds the rest is cancelled for later
        - the booking itself, on the version it would leave, holds nothing of it
        - a version without features is never held whole, whatever the plan holds
        - in a trial, is judged against the plan booked
    - a newer version held whole by the plan on the day it would take effect
        - is not offered where a ${by} brings it by the end of the booking’s period
        - is offered where that version comes only after the switch
        - a version that applies at once is judged against the plan of today
        - where the version a change binds by then cannot be read, none is offered, and nothing
          throws
    - a newer version held whole by the other add-ons on the day it would take effect
        - is offered where the add-on holding the export today switches to a version without it
          before then
        - is not offered where the add-on beside it switches to a version with the export before
          then
        - is offered where the add-on holding the export then switches to a version without it
          afterwards
        - is not offered where the add-on holding the export then keeps it on the version it
          switches to afterwards
- `packages/nest/tests/a-newer-add-on-version-is-taken.test.js`
    - an offer taken after the plan and the other add-ons came to hold it whole
        - is refused as changed, carrying no offer, and nothing moves or is written
- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where add-on versions are retired, they also take effect
        - the early switch names a plan that holds the replacement by the name the catalogue gives
          it
        - the retirement reads the plan version a change binds, to ask whether it holds the
          replacement
- `packages/nest/tests/a-retirement-move-ends-the-add-ons-it-includes.test.js`
    - the move at the date ends the add-ons the replacement includes
        - an add-on whose own retirement moves it, by the date, onto a version the replacement
          includes only in part runs on
        - one its retirement moves only after the date ends on the date
        - one its retirement moves onto that version, and a switch it took then moves on to one the
          replacement includes, both by the date, ends on the date
- `packages/nest/tests/a-scheduled-change-ends-what-it-includes-when-it-takes-effect.test.js`
    - the preview of a change scheduled for the end of the term names what will end then
        - an add-on its own retirement moves, by then, onto a version the plan includes only in part
          is not named
        - one its retirement moves only after then is named as ending
- `packages/nest/tests/a-subscriber-is-told-of-a-newer-add-on-version.test.js`
    - a newer add-on version the plan and the other add-ons already hold whole
        - is not told, and is told once the add-on that held the rest is cancelled
        - where the plan a subscription is set to change to cannot be read, the run tells the
          others, and says so once
- `packages/nest/tests/an-add-on-booking-switches-before-its-date.test.js`
    - a replacement the plan and the other add-ons came to hold whole after the notice
        - is refused, naming the plan and the add-on that hold it and the date it ends on instead
        - is refused as moving on the date all the same where the replacement adds to a quota
        - is refused where the plan names a feature of it by its old key, and goes through where
          nothing was replaced
        - is not shown as open on the page
        - goes through where they hold only part of it
        - goes through where the add-on that holds the rest is cancelled for later
- `packages/nest/tests/an-add-on-retirement-whose-replacement-is-held-already.test.js`
    - an add-on retirement whose replacement a booking’s plan holds already
        - is refused, counting those bookings under a blocker of their own
        - is not refused for a plan that holds only part of it, nor for one beside a plan that holds
          nothing of it
        - names the bookings that cannot run on it apart from those that hold it, each counted once
        - counts what the plan and another add-on running hold together, but not one cancelled for
          later
        - never counts a version that holds no feature
        - in a trial, asks of the plan booked
        - asks of the plan a retirement told moves the subscription to by the date, not after it
        - asks of the plan a retirement moves the subscription to where a change of rhythm alone
          lands before it
        - asks of the version a change binds where it leaves the version a retirement told of,
          whatever the retirement moves to
        - asks of the version a change scheduled by the date binds, and leaves out one whose version
          nothing reads, saying so once
        - counts a booking whose add-on beside it switches to a version with the export before the
          date, not one whose add-on switches away from it
    - a notice to a booking whose plan and add-ons came to hold the replacement
        - waits, and the operator’s list says why
        - goes out once the add-on that held the rest is cancelled
        - waits where the add-on beside it switches before the date to a version with the export
        - goes out where the add-on holding the export today switches before the date to a version
          without it
        - waits where what the plan holds at the date cannot be read; the run tells the others, and
          says so once
    - reinstating a booking the retirement did not reach, whose replacement is held already
        - says the plan and add-ons hold it already, and names no day to book it from
        - asks of the plan and the add-ons that stay on the day it could be booked
        - asks of each add-on that stays on the version it runs on the day it could be booked
- `packages/ui-vue/tests/component/an-operator-retires-an-add-on-version.test.ts`
    - an add-on retirement whose replacement the plan and add-ons beside it already include
        - refuses the announcement in the cockpit’s words, not the server’s
        - in German
        - beside bookings the replacement cannot run for, says both apart
- `packages/ui-vue-tenant/tests/component/a-newer-add-on-version-is-offered-beside-the-add-on.test.ts`
    - taking a newer add-on version
        - an offer gone meanwhile leaves the card, says why, and keeps the booking
        - an offer gone meanwhile leaves the card on the page of the tenant’s add-ons too
- `packages/ui-vue-tenant/tests/component/a-retired-add-on-version-is-announced-beside-the-add-on.test.ts`
    - a booking the platform will not reinstate
        - is told, where the plan and add-ons already include the replacement, that they do
    - the switch beside a retired add-on version
        - is refused in the reader’s language where the plan and add-ons already include the
          replacement, with the day as the app writes it
        - is refused on the page of the tenant’s add-ons in its words too

<!-- END proof -->

### SC-BUN-079 — An add-on booking ends on its date where the plan already includes its next version

🔵 _(Superseded on 2026-12-23 by `SC-BUN-095`.)_ 💰 Where a booking is set to continue on another
version of its add-on — a switch it took for the end of its term (`SC-BUN-081`), or the replacement
of a retired version (`SC-BUN-080`) — and, on that date, the plan together with the other running
add-ons not cancelled holds every feature of that version, the booking ends on the date instead of
moving: its tenant would pay from then for what the plan already gives them, and loses no feature by
the end. Held is the question an offer is left out by (`SC-BUN-076`), asked of the plan of that day
— the one a change scheduled for the day, or a retirement told for it, moves the subscription onto,
whether that was made by then or not — so the runs of one day end in the same state in either order.
The end is recorded, the contract written for it names it and carries no line for the booking, and
nothing is charged for the booking from the date. A version that adds to a quota moves as before,
since ending it would take away a quota that was paid for; so does one held only in part, and a
booking cancelled for later that the booking store cannot bring forward. Where it cannot be read
whether the version is held, the booking stays on the version it is on and the step stays due: the
run counts it as failed, logs it once per run and writes it to the audit log once until the server
restarts, and the next run decides again. Where the booking cannot be ended, or the contract of its
end cannot be written, the booking is put back and the step stays due; where it cannot be put back,
it stays ended and recorded, and the account writes the contract that names the end. In a trial the
booking ends with nothing recorded and no contract. The early switch to a replacement that is held
says that the add-on ends on the date while that holds, and for a replacement that adds to a quota
that it moves all the same.

_Source:_ #539

### SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version

🔵 _(Superseded on 2026-12-28 by `SC-BUN-113`.)_ 💰 Where a booking is set to continue on another
version of its add-on — a switch it took for the end of its term (`SC-BUN-081`), or the replacement
of a retired version (`SC-BUN-080`) — and, on that date, the plan together with the other running
add-ons not cancelled holds every feature of that version, the booking ends on the date instead of
moving: its tenant would pay from then for what the plan already gives them, and loses no feature by
the end. Held is the question an offer is left out by (`SC-BUN-076`), asked of the plan of that day
— the one a change scheduled for the day, or a retirement told for it, moves the subscription onto,
whether that was made by then or not — so the runs of one day end in the same state in either order.
The end is recorded, the contract written for it names it and carries no line for the booking, and
nothing is charged for the booking from the date. A version that adds to a quota moves as before,
since ending it would take away a quota that was paid for; so does one held only in part, and a
booking cancelled for later that the booking store cannot bring forward. Where it cannot be read
whether the version is held, the booking stays on the version it is on and the step stays due: the
run counts it as failed, logs it once per run and writes it to the audit log once until the server
restarts, and the next run decides again. Where the booking cannot be ended, or the contract of its
end cannot be written, the booking is put back and the step stays due; where it cannot be put back,
it stays ended and recorded, and the account writes the contract that names the end. In a trial the
booking ends with nothing recorded, and the one contract written is one concluded to begin later,
which then names it no more (`SC-BUN-108`). The early switch to a replacement that is held says that
the add-on ends on the date while that holds, and for a replacement that adds to a quota that it
moves all the same.

_Source:_ #539 · #339

### SC-BUN-113 — An add-on booking ends on its date where the plan already holds its next version

🟢 💰 Where a booking is set to continue on another version of its add-on — a switch it took for the
end of its term (`SC-BUN-110`), or the replacement of a retired version (`SC-BUN-080`) — and, on
that date, the plan together with the other running add-ons not cancelled holds every feature of
that version, the booking ends on the date instead of moving: its tenant would pay from then for
what the plan already gives them, and loses no feature by the end. Held is the question an offer is
left out by (`SC-BUN-076`), asked of the plan of that day — the one a change scheduled for the day,
or a retirement told for it, moves the subscription onto, whether that was made by then or not — so
the runs of one day end in the same state in either order. The end is recorded, the contract written
for it names it and carries no line for the booking, and nothing is charged for the booking from the
date. A version that adds to a quota moves as before, since ending it would take away a quota that
was paid for; so does one held only in part, and a booking cancelled for later that the booking
store cannot bring forward. Where it cannot be read whether the version is held, the booking stays
on the version it is on and the step stays due: the run counts it as failed, logs it once per run
and writes it to the audit log once until the server restarts, and the next run decides again. Where
the booking cannot be ended, or the contract of its end cannot be written, neither is: the booking
runs on and the step stays due. That contract keeps the notice period and the terms the tenant
agreed to. In a trial the booking ends with nothing recorded, and the one contract written is one
concluded to begin later, which then names it no more (`SC-BUN-108`). The early switch to a
replacement that is held says that the add-on ends on the date while that holds, and for a
replacement that adds to a quota that it moves all the same.

_Source:_ #539 · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-change-ends-the-add-ons-it-includes.test.js`
    - the bookings due to move on one date end where the plan of that day and the others hold them whole
        - of two due that hold each other with the plan, the dearer ends and the other moves
        - where the two cost the same per month, the older ends
        - a booking that stays never ends here, though it is held whole, and holds for one due
        - one due that adds to a quota never ends, and holds for another
        - one cancelled for later holds nothing: the booking due that it would complete moves
        - of three due, where two hold each other and the plan holds the third, the dearer of the
          two and the third end
        - a booking that stays holds only what it keeps: one that gives the calendar up later leaves
          the booking due to move
        - one due holds for another only what it keeps past the date
- `packages/nest/tests/an-add-on-booking-switches-before-its-date.test.js`
    - a replacement the plan and the other add-ons came to hold whole after the notice
        - is refused, naming the plan and the add-on that hold it and the date it ends on instead
        - is refused as moving on the date all the same where the replacement adds to a quota
- `packages/nest/tests/an-add-on-switch-at-the-end-of-its-term-and-its-contract-are-one.test.js`
    - a switch that cannot be written leaves nothing of it, and the next run makes it
        - ${what}: the store fails at the ${place}
        - the store fails for one booking: the run switches the other
        - the store fails to clear the switch of a booking that ended: the next run clears it
        - something booked before every attempt: recorded as moved, and made by the next run
        - a version without a price beside the plan: it stays due, recorded once with what it was
          refused for
    - a retirement and the tenant’s own switch both due, made late as on time
        - ${what} (${when})
        - a switch that cannot be made keeps the later move waiting, recorded once, and every month
          is charged once it can
        - an add-on paid by the year costs each year what it ran on (${when})
- `packages/nest/tests/an-add-on-version-held-on-its-date-ends.test.js`
    - ${what}, onto a version the plan of its date and the other add-ons hold whole
        - ends the booking on the date instead, recorded, named in the contract, and nothing of it
          charged from the date
        - ends it where the plan names the feature the version brings by its old key, and moves it
          where nothing was replaced
        - ends it on the date where the run comes days late, and a second run does nothing more
        - ends it where the plan holds part and another add-on that stays the rest, naming both
        - ends it in a trial, recording nothing to credit and writing no contract
        - ends it on the date where it was cancelled for a later day the store can bring forward
        - reads the plan of the date: a change to Business on the date, made or still to come, ends
          it alike
        - reads the plan of the date: a plan retirement told for the date, onto a version with DMS,
          ends it
        - ends it as the installation composes the run: a change to Business on the date, named as
          the catalogue names it
    - ${what}, onto a version not held whole at its date
        - moves the booking as before where the plan holds only part of it
        - moves it where the add-on holding the rest is cancelled for later, and so holds nothing
        - moves it where a change to Business lands only after the date
        - moves it where the version adds to a quota: ending it would take away storage it pays for
        - moves it where it is cancelled for a later day the store cannot bring forward: it runs to
          that day
    - ${what} whose end at the date cannot be made
        - leaves the booking as it was where whether the plan holds the version cannot be read, says
          so once a run, and the next run ends it
        - leaves it as it was where the booking store fails to end it, and the next run ends it once
        - leaves it as it was where the contract that names the end cannot be written, and the next
          run makes both
    - ${what}, beside another add-on weighed on the version it runs on at the date
        - moves the booking where the add-on that holds the rest today switches on the same date
          onto a version without it
        - ends it where another add-on moves on the same date, by a retirement it was told of, onto
          a version that holds the rest — as the installation composes the run
        - moves it where the version the add-on holding the rest runs on at the date cannot be read:
          that add-on holds nothing for it
        - moves the booking where the add-on holding the rest at the date moves on afterwards,
          ${how}, onto a version without it, and the calendar stays
        - ends it where that add-on moves on afterwards, ${how}, onto a version that keeps the rest
        - moves the booking where the version the add-on holding the rest moves on to afterwards
          cannot be read: that add-on keeps nothing for it
    - two add-ons moving on one date onto versions that hold each other with the plan
        - ends the dearer and moves the other, the tenant keeping every feature: the ${order.join('
          run, then the ')} run
        - ends the older where both cost the same, and moves the other: the ${order.join(' run, then
          the ')} run
        - ends the cheaper where it gives the calendar up after the date, rather than the dearer it
          would hold
        - ends the dearer where both switch in the same run, the cheaper asked first
    - the plan change, the add-on moves and the add-on switches of one date
        - end in the same state in whichever order the runs come
        - end the dearer of two that hold each other with Business in whichever order the runs come
        - end the dearer of one that switches and one that stays, holding each other with Business,
          in whichever order the runs come
- `packages/ui-vue-tenant/tests/component/a-retired-add-on-version-is-announced-beside-the-add-on.test.ts`
    - the switch beside a retired add-on version
        - is refused in the reader’s language where the plan and add-ons already include the
          replacement, with the day as the app writes it
        - is refused on the page of the tenant’s add-ons in its words too

<!-- END proof -->

### SC-BUN-084 — An add-on ends on its date only on the version and the switch the run decided for

🔵 _(Superseded on 2026-12-11 by `SC-BUN-090`.)_ 💰 Otherwise a tenant who takes another version of
an add-on just as the run ends it would lose the version they had just chosen. The run that makes a
booking's switch at the end of its term and the run that moves bookings off a retired version end a
booking the plan already holds (`SC-BUN-079`) only while it still stands on the version and with the
switch the run read it on: the booking store is asked to write the end on that condition, and the
shipped stores do. Where the booking moved between the read and the write, the end is not written,
nothing is credited, no contract is written for it, and the next run decides afresh. Where it stops:
the run that ends add-ons with a change of plan on its date decides without a version read, and ends
what it finds.

_Source:_ #339

### SC-BUN-090 — A run ends an add-on on a date only on the version and the switch it decided for

🔵 _(Superseded on 2026-12-28 by `SC-BUN-115`.)_ 💰 Otherwise a tenant who takes another version of
an add-on just as a run ends it would lose the version they had just chosen. Four runs end an add-on
on a date because the plan holds it, and each ends it only while it still stands on the version and
with the switch it was read on: the run that makes a booking's switch at the end of its term and the
run that moves bookings off a retired version, for a booking the plan already holds (`SC-BUN-095`),
as that run read it; the run that makes a scheduled change of plan and the run that makes a
retirement's move, for an add-on the new plan holds whole, as it was read under the lock on the
subscription (`SC-BUN-098`). The booking store is asked to write the end on that condition, and the
shipped stores do. Where the booking moved between the read and the write, the end is not written,
nothing is credited, no contract is written for it, and the next run decides afresh; a change of
plan or a move whose add-on moved so is not made either, and stays due.

_Source:_ #339

### SC-BUN-115 — A run ends an add-on on a date only on the version and the switch it decided for

🟢 💰 Otherwise a tenant who takes another version of an add-on just as a run ends it would lose the
version they had just chosen. Four runs end an add-on on a date because the plan holds it, and each
ends it only while it still stands on the version and with the switch it was read on under the lock
on the subscription (`SC-BUN-118`): the run that makes a booking's switch at the end of its term and
the run that moves bookings off a retired version, for a booking the plan already holds
(`SC-BUN-113`); the run that makes a scheduled change of plan and the run that makes a retirement's
move, for an add-on the new plan holds whole. The booking store is asked to write the end on that
condition, and the shipped stores do. Where the booking moved between that read and the write, the
end is not written, nothing is credited, no contract is written for it, and it is decided afresh, by
the same run or the next; a change of plan or a move whose add-on moved so is not made either, and
stays due.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-move-ends-the-add-ons-it-includes.test.js`
    - the move is decided before the lock and written under it
        - where an add-on is moved under the lock by a write that takes none, the move is decided
          again on the version it is on
- `packages/nest/tests/a-scheduled-change-is-made-under-the-lock.test.js`
    - a scheduled change the run cannot write stays due, with nothing of it written
        - where an add-on is moved under the lock by a write that takes none, nothing is written,
          and the next run decides it afresh
- `packages/nest/tests/an-add-on-version-held-on-its-date-ends.test.js`
    - ${what}, moved by the tenant while the run decides
        - ends nothing where the tenant moves the booking onto another version after the run read
          it, and the next run decides afresh
        - ends nothing and credits nothing where the tenant moves the booking onto another version
          as the run writes its end (${writes}), and the next run decides afresh

<!-- END proof -->

### SC-BUN-091 — A version switch moves an add-on only while its cancellation stands as it was read

🔵 _(Superseded on 2026-12-28 by `SC-BUN-112`.)_ 💰 Otherwise a tenant who takes a newer version of
an add-on a moment after a run or another booking ended it would be shown a server error, and in a
trial the add-on would stand ended and on the new version at once. A newer version taken at once,
one taken for the end of the term, the early switch to a retirement's replacement, and the run that
makes a switch at the end of a term write only while the booking's cancellation — whether it has
one, when it was declared and when it takes effect — stands as that step read it: the booking store
is asked to write on that condition, and the shipped stores do. Where it does not, the booking stays
on its version, no contract is written, nothing is charged, and an end and the credit of its rest
stand. A version taken is then refused with `BUNDLE_VERSION_OFFER_CHANGED` and the offer as it now
stands — none for an add-on that ended — or, where the same version is still offered, with
`SUBSCRIPTION_CHANGED`, and can be taken again; the early switch is refused with
`SUBSCRIPTION_CHANGED`; the run leaves the booking to the next run, which clears the switch of one
that ended (`SC-BUN-081`). A booking read as cancelled for a later day, and still so, moves and
keeps its cancellation. One that ended only after it moved, before the contract of its switch was
written — another request ended it, or the day it was cancelled for came — is put back onto the
version it left, and the switch is refused the same way, or left to the next run, rather than fail.

Where it stops: the write that puts a booking back, and a retirement's move on its date, move a
booking whatever its cancellation — the first has to succeed, the second takes along a booking
cancelled for a later day. Where a booking cannot be put back, the switch fails and the log names
the booking. And a booking store of the installation's own that ignores the condition moves a
booking as before, which in a trial leaves it ended and on the new version.

_Source:_ #339

### SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read

🟢 💰 Otherwise a tenant who takes a newer version of an add-on a moment after a run or another
booking ended it would be shown a server error, and in a trial the add-on would stand ended and on
the new version at once. A newer version taken at once, one taken for the end of the term, the early
switch to a retirement's replacement, a retirement's move on its date, and the run that makes a
switch at the end of a term write only while the booking's cancellation — whether it has one, when
it was declared and when it takes effect — stands as that step read it: the booking store is asked
to write on that condition, and the shipped stores do. Where it does not, the booking stays on its
version, no contract is written, nothing is charged, and an end and the credit of its rest stand. A
version taken is then refused with `BUNDLE_VERSION_OFFER_CHANGED` and the offer as it now stands —
none for an add-on that ended — or, where the same version is still offered, with
`SUBSCRIPTION_CHANGED`, and can be taken again; the early switch is refused with
`SUBSCRIPTION_CHANGED`; a run decides the booking again against what holds by then, and the next one
clears the switch of one that ended (`SC-BUN-110`). A booking read as cancelled for a later day, and
still so, moves and keeps its cancellation. The switch and its contract are written together, so a
booking that ends meanwhile is never moved first and taken back.

Where it stops: a booking store of the installation's own that ignores the condition moves a booking
as before, which in a trial leaves it ended and on the new version.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-booking-still-stands-where-it-was-read.test.js`
    - a booking's cancellation still stands as it was read
        - with none where none was read
        - declared at the same moment and taking effect at the same moment
        - not where ${what}
- `packages/nest/tests/a-switch-taken-for-a-term-end-is-made.test.js`
    - a switch whose booking ends before the run takes the lock
        - is not written at all, and the next run clears it and charges what the booking ran on
        - is made in the same run where it was cancelled for a later day, and keeps that
          cancellation
- `packages/nest/tests/a-version-switch-moves-an-add-on-only-as-it-was-read.test.js`
    - a version taken at once, beside a booking that ended a moment before
        - is refused with the offer as it stands — none — and the booking stays ended on its version
        - in a trial too, where no contract would have stopped it
    - a version taken for the end of the term, beside a booking that ended a moment before
        - is refused with the offer as it stands — none — and no switch is scheduled
        - nor beside one cancelled meanwhile for the day the switch would be made on
    - a version taken at once moves the booking only while its cancellation stands as it was read
        - a booking read cancelled for later, and still so, moves and keeps its cancellation
        - a booking ${what} is not moved: the tenant is told the subscription changed, and may take
          the offer again
- `packages/nest/tests/an-add-on-booking-moves-at-its-date.test.js`
    - the move at the date
        - takes along a booking cancelled for a later day between the decision and the lock
- `packages/nest/tests/an-add-on-booking-switches-before-its-date.test.js`
    - a booking that ended between the switch’s read and its write
        - is not moved: the switch is refused, and the booking stays ended on the version retired
        - nor is one the store’s write no longer claims
- `packages/nest/tests/an-add-on-switch-and-its-contract-are-one.test.js`
    - a newer version taken, where the offer is another by the time it is written
        - the plan changed in another tab to one that includes the add-on: refused with no offer
        - ended by another add-on that includes it, booked in another tab: refused with no offer,
          the end, its credit and that contract standing
        - the add-on ended: refused with no offer
        - the add-on ended a moment after the switch was asked for: refused with no offer too
        - the add-on moved to the version shown: refused with what is offered now, which is nothing
        - a version published meanwhile: refused with that one
        - the kind shown, now one that takes something away: refused with the offer as it stands
        - no kind named: refused as changed, and asked again scheduled for the end of the period,
          never made at once
        - in a trial: the booking moves alone, with no contract and nothing charged
        - in a trial, with a store that fails: refused with its code, and the booking stays
        - in a trial, with a store that fails when it is asked ${what}: refused with its code, and
          the booking stays
- `packages/nest/tests/an-add-on-switch-at-the-end-of-its-term-and-its-contract-are-one.test.js`
    - what the tenant does to the booking around its switch
        - cancelled for January before the lock, it is switched and keeps its cancellation
        - scheduled ${what} before the lock: the booking stands as it was left
        - ended ${when}, it is not switched, pays the version it ran on, and nothing stays scheduled
        - ended as the run decides, it is left to the next run, which clears its switch
        - ended after the day and booked again, only the booking that runs is in the contract

<!-- END proof -->

### SC-BUN-092 — A run on an add-on's date writes no first contract

🟢 💰 A contract names the whole of what a subscription pays: its plan and every add-on. Where a
subscription runs without one, the run that moves a booking on its date — onto the replacement of a
retired version (`SC-BUN-080`), or onto the version the subscriber took for the end of its term
(`SC-BUN-110`) — would write its first, and charge 49 for a plan nobody agreed a price for because
an add-on at 12 changed its version. So with no contract in force on the date the run neither moves
the booking nor ends it (`SC-BUN-113`): it stays on the version it is on, charged nothing, the run
writes the reason `no-contract` to the audit log once, and the first run after a contract is in
force makes the step. In a trial the step is made as before, since a trial is charged nothing.

Where it stops: a step the subscriber confirms at that moment — booking an add-on, a newer version
taken at once, the early switch to a replacement — writes the contract it is confirmed with, the
first one too.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-late-move-charges-no-time-without-a-contract.test.js`
    - the move of an add-on alone, with none from 20 November to 5 January
        - charges nothing of December, and January at the 8 of its replacement: moved ${when}
- `packages/nest/tests/a-successor-replaces-the-contract-in-force.test.js`
    - a contract a run writes in nobody’s place
        - is refused with SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED where none is in force, and nothing
          is written
        - is refused so by the freeze that writes it, which writes nothing
        - is refused where the contract in force ends as the freeze writes over it, and nothing is
          created
        - succeeds the contract in force
- `packages/nest/tests/an-add-on-version-held-on-its-date-ends.test.js`
    - an add-on of a subscription that runs without a contract on the date
        - ${what} that otherwise ${otherwise} leaves it as it was, concludes and charges nothing,
          and says why once
        - ${what} that otherwise ${otherwise} is not made where its contract ends ${moment}
        - ${what}, its agreement recorded, is not made where its contract ends as the run writes it
        - ${what} is made by the run that comes once a contract is in force
        - ${what} is made in a trial, whose contract is written when it converts

<!-- END proof -->

### SC-BUN-087 — An add-on's end and the record its credit is read from are written together

🔵 _(Superseded on 2026-12-28 by `SC-BUN-111`.)_ 💰 Otherwise a contract could name an add-on as
ended on a version it did not end on, or the account credit the rest of an end that was never
written. Every step that ends an add-on because something now holds it whole — a booking, the
undoing of a cancellation, an add-on chosen at onboarding, an activation, a change of plan or of
plan version, the switch to a retirement's replacement, and the runs that end an add-on on its date
— writes each end on one transaction with the record the account credits it from, where it records
one: an end the booking store does not write leaves no record, and a later end of the same booking
is recorded as it then ends. Where it stops: the conclusion of a checkout offer records no end of
its own; an end put back because the contract that names it could not be written keeps its record,
and while the booking runs on nothing is credited from it, but where the same booking later ends at
that very moment, the record still names the version it first ended on.

_Source:_ #339

### SC-BUN-111 — An add-on's end and the record its credit is read from are written together

🟢 💰 Otherwise a contract could name an add-on as ended on a version it did not end on, or the
account credit the rest of an end that was never written. Every step that ends an add-on because
something now holds it whole — a booking, the undoing of a cancellation, an add-on chosen at
onboarding, an activation, a change of plan or of plan version, the switch to a retirement's
replacement, and the runs that end an add-on on its date — writes each end on one transaction with
the record the account credits it from, where it records one: an end the booking store does not
write leaves no record, and a later end of the same booking is recorded as it then ends. Where it
stops: the conclusion of a checkout offer records no end of its own.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-booking-ends-the-add-on-it-includes.test.js`
    - the route ends the add-ons the booking holds whole at the moment it starts
        - the booking, the end of DMS and its record are written on the transaction that holds the
          lock, before it commits; the contract follows the commit
- `packages/nest/tests/a-plan-change-ends-the-add-on-it-includes.test.js`
    - the route ends the add-ons the plan includes at the moment it changes it
        - where the second add-on moved as it is ended, the first is not ended either, and nothing
          is recorded
        - where the store fails on the second add-on, the first is not ended either, and nothing is
          recorded
        - where the ends cannot be recorded, nothing ends, nothing of the change is written, and the
          request is refused with a code
    - an activation ends the add-ons its plan includes
        - where one of two add-ons moved as it is ended, the other ends and is recorded, and the one
          that moved runs on with no record
- `packages/nest/tests/an-add-on-end-and-its-record-are-written-together.test.js`
    - an end and its record, on the transaction handed in
        - read, ended and recorded on that transaction, and nowhere beside it
        - a booking that moved is not ended and leaves no record; the others are ended and recorded,
          and what to do is the caller’s
    - all of them or none, on the transaction of the lock
        - where the second moved, the first is not ended either, nothing is recorded, and the change
          is refused as changed
        - where the store fails on the second, nothing is ended or recorded, and the failure is
          thrown
        - where the record cannot be written, no booking stays ended
    - each that stands, on the transaction of the lock
        - where the second moved, the first ends and is recorded, and the one that moved runs on,
          named, with no record
        - where the store fails on the second, the failure is thrown, and the first is not ended
          either once the transaction rolls back
- `packages/nest/tests/an-add-on-version-held-on-its-date-ends.test.js`
    - ${what}, moved by the tenant while the run decides
        - ends nothing and credits nothing where the tenant moves the booking onto another version
          as the run writes its end (${writes}), and the next run decides afresh
- `packages/nest/tests/the-add-ons-chosen-at-onboarding-are-written-together.test.js`
    - the add-ons chosen at onboarding
        - one whose running add-on moved meanwhile is not booked, ends nothing, and is named; the
          others are booked

<!-- END proof -->

### SC-BUN-082 — An add-on holds for another only the features it keeps

🟢 💰 Wherever an add-on ends, or a version of one is left out, because the plan and the other running
add-ons hold every feature of it (`SC-CHG-054`, `SC-CHG-049`, `SC-CHG-031`, `SC-SUB-061`,
`SC-BUN-085`, `SC-BUN-076`, `SC-BUN-113`), another add-on counts only with the features it keeps:
those it brings on the version it runs on that day and on every version it is already set to move
onto afterwards, by a switch of its own or a retirement it was told of. One whose next version
cannot be read holds nothing, as one cancelled for later holds nothing. Otherwise an add-on would
end on account of a feature the other is about to give up, and its tenant would lose that feature
for good. The add-on that is weighed is itself measured by every feature it brings on that day. Two
questions are asked of the day alone, whatever comes after it: whether an add-on that is being
booked is held already (`SC-BUN-075`), and which add-ons a checkout offer includes when it is
concluded (`SC-MKT-036`).

_Source:_ #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-change-ends-the-add-ons-it-includes.test.js`
    - a change of plan ends the add-ons the new plan holds whole
        - an add-on holds for another only what it keeps: one that gives DMS up later does not end
          DMS
        - whether one that gives a feature up later is itself held is asked of every feature it
          brings now
    - a change of plan keeps an add-on for its quota, though the new plan holds its features
        - an add-on that gives a feature up later is not what holds it for one kept for its quota
    - a booking ends the running add-ons it comes to hold whole
        - an add-on holds for another only what it keeps: one that gives DMS up later does not end
          Archive
- `packages/nest/tests/a-covered-add-on-is-not-booked.test.js`
    - an add-on a plan ahead holds whole only with an add-on that stays
        - is refused all the same where the add-on beside it gives the feature up after the move:
          the refusal asks of the day alone

<!-- END proof -->

### SC-BUN-061 — A plan change asks every version a booking continues on

🟢 💰 A plan change that `SC-BUN-044` names is refused where a version a booking continues on could
not run beside the plan it moves to: the replacement of a retirement the booking was told of, and a
newer version it took for the end of its term (`SC-BUN-107`), each from its date, in the order the
booking reaches them. A switch that lands before the retirement's date takes the booking off the
version retired, so the replacement is not asked; one that lands on that date or after it is made
from the replacement, so both are. A booking that ends by such a date — or whose subscription does
— is not asked about that version, nor any after it. The refusal names the version in the way and
its date, as `SC-BUN-044` says; the day it names for the booking to end counts no minimum term while
a retirement the booking was told of is ahead (`SC-BUN-045`), whichever version stands in the way,
and a switch the booking took lifts none.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-plan-change-cannot-strand-a-bundle.test.js`
    - a plan change, and an add-on told it continues on another version
        - a switch the booking took for the end of its term is asked the same way, from its date
        - a switch the booking took lifts no minimum term from the day it can end
        - where it took a switch for after the retirement’s date, asks the switch’s version as well
        - where its switch lands before the retirement’s date, asks the switch’s version and not the
          replacement
        - asks the replacement where the switch lands on the retirement’s date, and not where it
          lands a moment before
        - asks nothing of a version after a date by which the booking ends
        - counts no minimum term while the retirement is ahead, whichever version stands in the way

<!-- END proof -->

### SC-BUN-062 — An add-on that grants a withdrawn feature can be ended at once on its own

🟢 💰 Where a booking rather than the plan grants the feature a withdrawal takes away, the tenant's
administrator may end that booking at once while the feature is missing, and the subscription runs
on; the booking is credited its own unused rest (`SC-PRIC-075`). A booking already cancelled for a
later date can end at once too, provided the application's booking store can end it early.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-read-only-tenant-may-still-leave.test.js`
    - a read-only tenant leaving
        - is let through ending an add-on at once, an invoice unpaid notwithstanding
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - ending a booking at once
        - ends it alone, now, writes the contract again and credits its unused rest
        - brings forward a booking cancelled for a later date
        - is refused for a booking it did not reach, or whose version no longer grants it
        - is refused once the booking has ended
        - is refused to look again where another request cancelled the booking first, and nothing
          follows
        - is refused to look again where another request removed the booking first, and nothing
          follows

<!-- END proof -->

### SC-BUN-067 — An add-on ended at once and the contract without it are one

🔵 _(Superseded on 2026-12-29 by `SC-BUN-117`.)_ 💰 An add-on ended at once (`SC-BUN-062`) ends
together with the contract written without it, or does not end. What holds without the add-on — the
subscriber that contract is concluded with, and the tax decided for them — is asked before anything
is written, by the preview as by the end, and the end is refused with that reason; in a trial the
subscriber alone is asked. Nothing about the add-on being ended is asked there: one the application
can no longer price is still ended. The contract is composed once the booking has ended, without it.
Where that contract is refused or cannot be written, the booking is put back on the cancellation it
had — none, or the one declared for a later date — and the end is refused, with the contract's
reason or with the fact that it could not be written: nothing is credited, and the subscriber is
told of no end. Left ended under the contract that still names it, the add-on would go on granting
its features, since the entitlements read that contract first. Only where putting it back fails as
well, or the application's booking store cannot put a booking back, does the end stand without its
contract, and that is logged with the booking and the tenant.

_Source:_ #338

### SC-BUN-117 — An add-on ended at once and the contract without it are one

🟢 💰 An add-on ended at once (`SC-BUN-062`) ends together with the contract written without it, or
does not end. What holds without the add-on — the subscriber that contract is concluded with, and
the tax decided for them — is asked before anything is written, by the preview as by the end, and
the end is refused with that reason. Nothing about the add-on being ended is asked there: one the
application can no longer price is still ended.

In a trial that writes no contract the subscriber alone is asked; where one is in force already, or
is concluded and has not begun, it is written without the add-on as well.

The end, the record the credit is reckoned from and the contract are written together or not at all:
where the contract is refused, the end is refused with that reason, where it cannot be written, with
`FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN`, and where the subscription, its add-ons or its
contracts moved since the end was decided, with `CANCELLATION_TERMS_CHANGED`. The add-on then runs
on as it did, nothing is credited, the subscriber is told of no end, and a repeat credits once.

Where it stops: a withdrawal lifted in the moment the end is written does not stop it.

_Source:_ #338, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - an add-on ended at once under a withdrawal, against PostgreSQL
        - ${what} refused by the database: nothing stands, and the next end is whole
        - a commit the database refuses, everything written: nothing stands, and the next end is
          whole
        - two at once: one ends it and is credited once, the other waits and is refused as changed
        - an add-on booked first: the end waits, is refused as changed, and made again leaves it in
          the contract
        - the end first: an add-on booked waits, and joins the contract without the one ended
        - the end first: a run that charges the account waits, and the month is charged and its rest
          credited once
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - an add-on ended at once under a withdrawal, against PostgreSQL
        - ${what} refused by the database: nothing stands, and the next end is whole
        - a commit the database refuses, everything written: nothing stands, and the next end is
          whole
        - two at once: one ends it and is credited once, the other waits and is refused as changed
        - an add-on booked first: the end waits, is refused as changed, and made again leaves it in
          the contract
        - the end first: an add-on booked waits, and joins the contract without the one ended
        - the end first: a run that charges the account waits, and the month is charged and its rest
          credited once
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - an add-on ended at once, and the contract without it
        - is composed before anything is written: from now, until the subscription ends, with no
          line for the add-on
        - is written on the transaction the end and its record are written on
        - is none in a trial that has none, where the subscriber alone is asked
        - is none where the installation keeps no contracts, and the add-on ends
        - where ${asks} is refused, the end and its preview are refused with that reason, and
          nothing is written
        - that cannot be composed refuses the end and its preview with a code of its own, and
          nothing is written
        - of an add-on the source can no longer price is still ended, and the contract written with
          it names it no more
        - the store fails to write leaves the booking as it was read, refuses the end with a code,
          and tells and credits nobody
        - the store fails to write leaves a booking cancelled for a later date on that cancellation
        - refused as it is written, for a reason of its own, refuses the end with that reason
        - that finds what it was composed from moved asks the tenant to look again
- `packages/nest/tests/an-end-at-once-and-its-contract-are-one.test.js`
    - an add-on ended at once: what the months cost
        - what
        - a billing run between its decision and its write, which writes the contract again: refused
          with nothing written, and ended when it is asked for again
        - it answers the credit it was shown, and that is the one the account writes
        - ${another.label} booked in another tab: refused with nothing written, and ended when it is
          asked for again
        - ${another.label} booked while DMS ends: the booking decides again, and no contract names
          DMS
        - asked for twice at once: ended and credited once, the other refused, and again has ended
          already
    - an add-on ended at once: a store that fails
        - twice at the ${place}: refused with its code and nothing written, then ended, credited and
          told once
        - at the ${place}, with a billing run before it is asked for again: the run credits nothing
        - at the ${place}, of an add-on cancelled for 1 December: it ends on that day still
        - composing the contract: refused with that code, before it as well, and nothing written
    - an add-on ended at once: what moved between its decision and its write
        - ${what}: refused as changed, and ended when it is asked for again
        - the subscriber’s country, which decides the rate: refused as changed, then agreed at the
          new rate
        - a contract written while it holds the lock, by a request that takes none: refused as
          changed, and that one stands alone
        - a withdrawal lifted while a change of plan is due: refused, and the change is not made
        - the question before it makes no change that is due
    - an add-on ended at once: the contract it ends in
        - ${what}: is, field for field, the one the freeze writes for a booking that ended
        - ends where the subscription does
        - is written for an add-on that can no longer be priced beside the plan, which ends
        - is refused for another add-on without a price beside the plan, before it and as it ends,
          with nothing written
        - is a first one where the subscription is under none
        - is none where the installation keeps none: the add-on ends alone
        - is written without an account too, where nothing is credited
        - a store that cannot bring a declared end forward: refused, before it as well, and the
          add-on ends as declared
    - an add-on ended at once in a trial
        - with no contract: none is written, and nothing credited
        - with one in force: its successor names the add-on no more, and its rights end at once
        - with one that begins with December: it names the add-on on no day
        - with one that begins with December, and a store that fails at the ${place}: refused, and
          nothing written
        - with ${what}, and a store that fails there: refused, before it as well, and nothing
          written
        - with one that begins with December, written again in another tab: refused as changed
- `packages/nest/tests/no-change-swallows-its-contract.test.js`
    - a freeze whose failure is only logged
        - is found where it is
        - is the one inside the helper that names the journal as what heals it

<!-- END proof -->

### SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract

🔵 _(Superseded on 2026-12-28 by `SC-BUN-114`.)_ 💰 Otherwise a tenant who changes the plan in one
tab while booking an add-on in another could go on paying for an add-on the new plan holds whole —
15 a month for DMS beside Business, which includes it — or lose the version of an add-on just taken
that the new plan does not hold whole; and so could a tenant who books while a change it scheduled
for later, or a retirement's move, is made on its date.

An add-on booking, the withdrawal of a cancellation, the add-ons chosen at onboarding, the
conclusion of a checkout offer, a change of plan or of plan version a tenant asks for — made now or
scheduled for later, a version offer taken, or the early switch to a retirement's replacement —, the
activation at onboarding, and the runs that make a scheduled change of plan or a retirement's move
on its date take the same lock on the tenant's subscription, and whichever comes second reads what
the first wrote. Each of them but the conclusion is written on the transaction that holds the lock,
with the ends of the add-ons it holds whole, each end written only while the add-on still stands on
the version and with the switch it was read on under the lock (`SC-BUN-090`), and a change of plan
or plan version with its contract too (`SC-CHG-048`, `SC-CHG-037`): whoever comes second finds the
add-ons ended and the contract in force.

What each of them decided on is read again under the lock and compared: the subscription's record,
which carries the whole change it has scheduled — the plan, the rhythm, the plan version and the
moment —, the add-ons running at the moment it is decided for, and the tenant's contracts in force
then or beginning later. A conclusion that then finds the add-ons running otherwise than it weighed
them is refused with `CHECKOUT_OFFER_CHANGED`, and nothing is written (`SC-MKT-036`). A booking or a
withdrawal whose subscription, running add-ons or contracts moved after it was decided is decided
again, against what now runs (`SC-BUN-075`); where `BOOKING_ATTEMPTS` decisions in a row each find
it moved, it is refused with `SUBSCRIPTION_CHANGED`, and nothing is written.

A change of plan or plan version a tenant asks for and an activation are decided once, on what the
page showed: where what they were decided on moved after the decision, or, for a change, an add-on
it ends moved between the read under the lock and its end, or what its contract was composed from
moved, it is refused with `SUBSCRIPTION_CHANGED`, and nothing of it is written — no plan, no end, no
record of an end, no contract, and for an activation no code redeemed. An activation whose add-on
moved there stands: that add-on runs on, the others end, and the activation's warnings name it.

A run was shown to nobody, so it refuses nobody: where what it was decided on moved, the change or
the move is decided again, at the moment it takes effect, against what now runs; where
`BOOKING_ATTEMPTS` decisions in a row each find it moved, nothing of it is written, it stays due,
its audit entry says `subscription-moved`, and the next run decides it again. Where an add-on a run
ends moved between the read under the lock and its end, nothing of the change or the move is
written, nothing is recorded, and the next run decides it again. A run makes a scheduled change only
as it is still scheduled: one the subscriber scheduled anew or withdrew after the run found it is
not made as found, nothing is recorded, and the next run makes the change scheduled then. Where a
store fails while a change, a move or an activation is written, nothing of it is written either: the
request fails, and a run leaves the change or the move due and logs why.

The add-ons chosen at onboarding are decided again as a booking is; where the subscription is no
longer what the activation wrote — another tab concluded an offer, changed the plan or cancelled in
between — none of them is booked, and the activation's warnings say so. Two tenants never wait for
each other: a run takes each tenant's lock on a transaction of its own, one after the other, and one
tenant that fails leaves the others made.

Where it stops: the add-ons a conclusion holds whole end after it lets the lock go (`SC-MKT-036`),
and the runs that move or end an add-on on its date and the cancellation or version switch of an
add-on take no lock. The contract of an activation, of the early switch to a replacement and of a
retirement's move is written once the lock is let go, and so is the write that takes a switch or a
move back where that contract cannot be written (`SC-SUB-060`, `SC-SUB-059`): a booking decided in
between is decided against the plan that write then takes back, and is not decided again. The
charges any of them records are written after the lock as well. The redemption of a promo code takes
no turn on the subscription (`SC-CHG-048`).

A subscription store of the installation's own that leaves the rhythm and the plan version of the
scheduled change off the subscription's record lets a change scheduled anew in only those, between a
run's decision and its lock, be made as the run found it; so does an installation that binds no
subscription usage port, whose run reads nothing of the subscription before it writes. The tenant's
cached entitlements are dropped once a write commits, in the instance that wrote it (`SC-ENTL-027`).
A booking written after the conclusion of a contract that begins later reads that contract under the
lock and is written into it (`SC-BUN-108`); a cancellation, a version switch or a run that changes
the add-ons beside such a contract is written without the lock, and the contract is written after
it, under the lock.

_Source:_ #339 (decided 2026-12-24)

### SC-BUN-114 — A tenant's writes and the runs wait for each other, and a plan change carries its contract

🔵 _(Superseded on 2026-12-29 by `SC-BUN-118`.)_ 💰 Otherwise a tenant who changes the plan in one tab
while booking an add-on in another could go on paying for an add-on the new plan holds whole — 15 a
month for DMS beside Business, which includes it — or lose the version of an add-on just taken that
the new plan does not hold whole; and so could a tenant who books while a change it scheduled for
later, or a retirement's move, is made on its date.

An add-on booking, the withdrawal of a cancellation, the add-ons chosen at onboarding, the
conclusion of a checkout offer, a change of plan or of plan version a tenant asks for — made now or
scheduled for later, a version offer taken, or the early switch to a retirement's replacement —, a
newer version of an add-on taken, now or for the end of its term, the early switch to the
replacement of an add-on version, the activation at onboarding, and the runs that make a scheduled
change of plan or a retirement's move, or move or end an add-on, on its date take the same lock on
the tenant's subscription, and whichever comes second reads what the first wrote. Each of them but
the conclusion is written on the transaction that holds the lock, with the ends it makes of add-ons
held whole, each written only while the add-on still stands on the version and with the switch it
was read on under the lock (`SC-BUN-115`), and a change of plan or plan version, a retirement's move
and a change of an add-on's version with its contract too (`SC-CHG-048`, `SC-CHG-037`, `SC-SUB-060`,
`SC-BUN-107`, `SC-BUN-110`): whoever comes second finds the add-ons ended and the contract in force.
The cancellation of the subscription (`SC-CANC-040`), the conversion of a trial (`SC-SUB-056`), and
the writes that end a contract with its subscription or continue one that begins later
(`SC-BUN-108`) take that lock as well, and so does a write an application counts against a limit
(`enforceLimit`).

What each of them decided on is read again under the lock and compared: the subscription's record,
which carries the whole change it has scheduled — the plan, the rhythm, the plan version and the
moment —, the add-ons running at the moment it is decided for, and the tenant's contracts in force
then or beginning later. A conclusion that then finds the add-ons running otherwise than it weighed
them is refused with `CHECKOUT_OFFER_CHANGED`, and nothing is written (`SC-MKT-036`). A booking or a
withdrawal whose subscription, running add-ons or contracts moved after it was decided is decided
again, against what now runs (`SC-BUN-075`); where `BOOKING_ATTEMPTS` decisions in a row each find
it moved, it is refused with `SUBSCRIPTION_CHANGED`, and nothing is written.

A change of plan or plan version a tenant asks for, a newer version of an add-on taken, the early
switch to its replacement and an activation are decided once, on what the page showed: where what
they were decided on moved after the decision, or, for a change, an add-on it ends moved between the
read under the lock and its end, or what its contract was composed from moved, it is refused with
`SUBSCRIPTION_CHANGED` — an add-on's newer version with what `SC-BUN-112` names —, and nothing of it
is written — no plan, no end, no record of an end, no contract, and for an activation no code
redeemed. An activation whose add-on moved there stands: that add-on runs on, the others end, and
the activation's warnings name it.

A run was shown to nobody, so it refuses nobody: where what it was decided on moved, the change, the
switch or the move is decided again, at the moment it takes effect, against what now runs; where
`BOOKING_ATTEMPTS` decisions in a row each find it moved, nothing of it is written, it stays due,
its audit entry says `subscription-moved`, and the next run decides it again. Where an add-on a run
ends moved between the read under the lock and its end, nothing of it is written, nothing is
recorded, and it is decided again, by the same run or the next. A run makes a scheduled change or
switch only as it is still scheduled: one the subscriber scheduled anew or withdrew after the run
found it is not made as found, nothing is recorded, and the next run makes the change scheduled
then. Where a store fails while a change, a move or an activation is written, nothing of it is
written either: the request fails, and a run leaves the change or the move due and logs why.

The add-ons chosen at onboarding are decided again as a booking is; where the subscription is no
longer what the activation wrote — another tab concluded an offer, changed the plan or cancelled in
between — none of them is booked, and the activation's warnings say so. Two tenants never wait for
each other: a run takes each tenant's lock on a transaction of its own, one after the other, and one
tenant that fails leaves the others made.

Where it stops: the add-ons a conclusion holds whole end after it lets the lock go (`SC-MKT-036`).
The cancellation of an add-on, and the end at once a feature withdrawal opens (`SC-CANC-024`), take
no lock. The contract of an activation and that of a booking are written once the lock is let go
(`SC-CHG-056`). The charges any of them records are written after the lock as well. The redemption
of a promo code takes no turn on the subscription (`SC-CHG-048`).

A subscription store of the installation's own that leaves the rhythm and the plan version of the
scheduled change off the subscription's record lets a change scheduled anew in only those, between a
run's decision and its lock, be made as the run found it; so does an installation that binds no
subscription usage port, whose run reads nothing of the subscription before it writes. The tenant's
cached entitlements are dropped once a write commits, in the instance that wrote it (`SC-ENTL-027`).
A booking written after the conclusion of a contract that begins later reads that contract under the
lock and is written into it (`SC-BUN-108`); a cancellation, or a run that moves or ends an add-on in
a trial, beside such a contract leaves it to be written after it, under the lock.

_Source:_ #339 (decided 2026-12-24)

### SC-BUN-118 — A tenant's writes and the runs wait for each other, and a plan change carries its contract

🟢 💰 Otherwise a tenant who changes the plan in one tab while booking an add-on in another could go
on paying for an add-on the new plan holds whole — 15 a month for DMS beside Business, which
includes it — or lose the version of an add-on just taken that the new plan does not hold whole; and
so could a tenant who books while a change it scheduled for later, or a retirement's move, is made
on its date. And a tenant who ends a subscription at 49 a month at once, halfway through the month,
would be answered a credit of 24.50 and credited 30.50, had they booked an add-on at 12 in the
moment it was written.

An add-on booking, the withdrawal of a cancellation, the add-ons chosen at onboarding, the
conclusion of a checkout offer, a change of plan or of plan version a tenant asks for — made now or
scheduled for later, a version offer taken, or the early switch to a retirement's replacement —, a
newer version of an add-on taken, now or for the end of its term, the early switch to the
replacement of an add-on version, the activation at onboarding, the end at once of an add-on or of
the subscription that a feature withdrawal opens (`SC-BUN-117`, `SC-CANC-024`), and the runs that
make a scheduled change of plan or a retirement's move, or move or end an add-on, on its date take
the same lock on the tenant's subscription, and whichever comes second reads what the first wrote.
Each of them but the conclusion is written on the transaction that holds the lock, with the ends it
makes of add-ons held whole, each written only while the add-on still stands on the version and with
the switch it was read on under the lock (`SC-BUN-115`), and a change of plan or plan version, a
retirement's move, a change of an add-on's version and the end of an add-on at once with its
contract too (`SC-CHG-048`, `SC-CHG-037`, `SC-SUB-060`, `SC-BUN-107`, `SC-BUN-110`, `SC-BUN-117`):
whoever comes second finds the add-ons ended and the contract in force. The cancellation of the
subscription (`SC-CANC-040`), the conversion of a trial (`SC-SUB-056`), and the writes that end a
contract with its subscription or continue one that begins later (`SC-BUN-108`) take that lock as
well, and so does a write an application counts against a limit (`enforceLimit`).

What each of them decided on is read again under the lock and compared: the subscription's record,
which carries the whole change it has scheduled — the plan, the rhythm, the plan version and the
moment —, the add-ons running at the moment it is decided for, and the tenant's contracts in force
then or beginning later. A conclusion that then finds the add-ons running otherwise than it weighed
them is refused with `CHECKOUT_OFFER_CHANGED`, and nothing is written (`SC-MKT-036`). A booking or a
withdrawal whose subscription, running add-ons or contracts moved after it was decided is decided
again, against what now runs (`SC-BUN-075`); where `BOOKING_ATTEMPTS` decisions in a row each find
it moved, it is refused with `SUBSCRIPTION_CHANGED`, and nothing is written.

A change of plan or plan version a tenant asks for, a newer version of an add-on taken, the early
switch to its replacement and an activation are decided once, on what the page showed: where what
they were decided on moved after the decision, or, for a change, an add-on it ends moved between the
read under the lock and its end, or what its contract was composed from moved, it is refused with
`SUBSCRIPTION_CHANGED` — an add-on's newer version with what `SC-BUN-112` names —, and nothing of it
is written — no plan, no end, no record of an end, no contract, and for an activation no code
redeemed. An activation whose add-on moved there stands: that add-on runs on, the others end, and
the activation's warnings name it.

An end at once is decided once as well, on the credit it answers, and refused with
`CANCELLATION_TERMS_CHANGED` where any of that moved: neither the end nor the record its credit is
reckoned from is written, nothing is credited, and the page asks again.

A run was shown to nobody, so it refuses nobody: where what it was decided on moved, the change, the
switch or the move is decided again, at the moment it takes effect, against what now runs; where
`BOOKING_ATTEMPTS` decisions in a row each find it moved, nothing of it is written, it stays due,
its audit entry says `subscription-moved`, and the next run decides it again. Where an add-on a run
ends moved between the read under the lock and its end, nothing of it is written, nothing is
recorded, and it is decided again, by the same run or the next. A run makes a scheduled change or
switch only as it is still scheduled: one the subscriber scheduled anew or withdrew after the run
found it is not made as found, nothing is recorded, and the next run makes the change scheduled
then. Where a store fails while a change, a move, an end at once or an activation is written,
nothing of it is written either: the request fails, and a run leaves the change or the move due and
logs why.

The add-ons chosen at onboarding are decided again as a booking is; where the subscription is no
longer what the activation wrote — another tab concluded an offer, changed the plan or cancelled in
between — none of them is booked, and the activation's warnings say so. Two tenants never wait for
each other: a run takes each tenant's lock on a transaction of its own, one after the other, and one
tenant that fails leaves the others made.

Where it stops: the add-ons a conclusion holds whole end after it lets the lock go (`SC-MKT-036`).
The cancellation of an add-on takes no lock, and the contract of a subscription that ends is ended
after its end, under the lock taken again (`SC-CANC-046`). The contract of an activation and that of
a booking are written once the lock is let go (`SC-CHG-056`). The charges any of them records are
written after the lock as well. The redemption of a promo code takes no turn on the subscription
(`SC-CHG-048`).

A subscription store of the installation's own that leaves the rhythm and the plan version of the
scheduled change off the subscription's record lets a change scheduled anew in only those, between a
run's decision and its lock, be made as the run found it; so does an installation that binds no
subscription usage port, whose run reads nothing of the subscription before it writes. The tenant's
cached entitlements are dropped once a write commits, in the instance that wrote it (`SC-ENTL-027`).
A booking written after the conclusion of a contract that begins later reads that contract under the
lock and is written into it (`SC-BUN-108`); a cancellation, or a run that moves or ends an add-on in
a trial, beside such a contract leaves it to be written after it, under the lock.

_Source:_ #338, #339 (decided 2026-12-29)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-booking-beside-another.integration.test.js`
    - a contract that begins later, written by two requests at once, against PostgreSQL
        - two add-ons booked at once: the second waits, and the contract names both
        - an add-on booked while the offer is concluded: it waits, and that contract names it
        - an offer concluded while an add-on is booked: it waits, is refused as changed, and names
          it when concluded again
- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a plan change beside another request of its tenant, against PostgreSQL
        - two at once: one is made and charged once, the other waits and is refused as changed
        - the change first: an add-on booked waits, and joins the contract of the new plan
        - the change first: an add-on the new plan includes waits, and is refused as covered
        - an add-on booked first: the change waits, and is refused as changed with nothing written
    - what else meets an add-on’s move on its date, against PostgreSQL
        - beside another step of its tenant: ${what}
    - a subscription ended at once under a withdrawal, against PostgreSQL
        - its end and the record of it are one › ${what} refused by the database: nothing stands,
          and the next end is whole
        - its end and the record of it are one › a commit the database refuses, everything written:
          nothing stands, and the next end is whole
        - its end and the record of it are one › two at once: one ends it and is credited once, the
          other waits and is refused as changed
        - its end and the record of it are one › an add-on booked first: the end waits, is refused
          as changed, and made again credits it as well
        - its end and the record of it are one › the end first: an add-on booked waits, and is
          refused
        - its end and the record of it are one › a run that charges the account beside it: the month
          is charged and its rest credited once
- `packages/adapter-prisma/tests/integration/a-booking-beside-another.integration.test.js`
    - a contract that begins later, written by two requests at once, against PostgreSQL
        - two add-ons booked at once: the second waits, and the contract names both
        - an add-on booked while the offer is concluded: it waits, and that contract names it
        - an offer concluded while an add-on is booked: it waits, is refused as changed, and names
          it when concluded again
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a plan change beside another request of its tenant, against PostgreSQL
        - two at once: one is made and charged once, the other waits and is refused as changed
        - the change first: an add-on booked waits, and joins the contract of the new plan
        - the change first: an add-on the new plan includes waits, and is refused as covered
        - an add-on booked first: the change waits, and is refused as changed with nothing written
    - what else meets an add-on’s move on its date, against PostgreSQL
        - beside another step of its tenant: ${what}
    - a subscription ended at once under a withdrawal, against PostgreSQL
        - its end and the record of it are one › ${what} refused by the database: nothing stands,
          and the next end is whole
        - its end and the record of it are one › a commit the database refuses, everything written:
          nothing stands, and the next end is whole
        - its end and the record of it are one › two at once: one ends it and is credited once, the
          other waits and is refused as changed
        - its end and the record of it are one › an add-on booked first: the end waits, is refused
          as changed, and made again credits it as well
        - its end and the record of it are one › the end first: an add-on booked waits, and is
          refused
        - its end and the record of it are one › a run that charges the account beside it: the month
          is charged and its rest credited once
- `packages/nest/tests/a-booking-and-a-conclusion-take-one-lock.test.js`
    - a booking and a conclusion for one tenant, one after the other
        - a conclusion that asks while a booking holds the lock reads the booking, is refused as
          changed, and writes nothing
        - concluded again, the contract names the add-on booked meanwhile
        - a booking that asks while a conclusion holds the lock reads the plan it concluded, and is
          refused where that plan holds the add-on
        - a booking that asks while a conclusion holds the lock, of an add-on the plan does not
          hold, is written and re-freezes the contract concluded
    - the add-ons chosen at onboarding, and a booking or a conclusion in another tab
        - a conclusion that asks while onboarding books holds the lock reads the add-on, is refused
          as changed, and writes nothing
        - onboarding that asks while a booking holds the lock reads it, and does not book the add-on
          twice
        - onboarding that asks while a conclusion holds the lock reads the subscription it left, and
          books nothing
    - undoing a cancellation and a conclusion for one tenant, one after the other
        - undoing a cancellation that asks while a conclusion holds the lock reads the contract
          concluded, and re-freezes it
        - a conclusion that asks while a cancellation is being undone waits for it, and names the
          add-on running on
    - the lock a booking is written under
        - is the tenant’s own: a booking of another tenant does not wait for it
        - writes nothing where the subscription moves before each of ${BOOKING_ATTEMPTS} attempts,
          and says it changed
        - decides again where only the window the booking is priced from rolled
        - decides again where the subscription moved once, and writes what the second decision read
- `packages/nest/tests/a-booking-ends-the-add-on-it-includes.test.js`
    - the route ends the add-ons the booking holds whole at the moment it starts
        - the booking, the end of DMS and its record are written on the transaction that holds the
          lock, before it commits; the contract follows the commit
- `packages/nest/tests/a-contract-concluded-meanwhile-moves-what-a-write-stands-on.test.js`
    - an offer concluded while a write is decided, moving neither the subscription row nor a booking
        - an activation: refused as changed, and nothing of it is written — no plan, no end of DMS,
          no contract of its own
        - an activation asked again once the page reads it: refused for the offer’s contract
        - a change of plan, the offer’s contract beginning only next month: refused as changed, and
          nothing of it is written
        - a booking in the trial: decided again against the offer’s contract, which then names the
          add-on
    - the contracts a write stands on
        - a contract concluded at every decision of a booking: refused as changed after
          BOOKING_ATTEMPTS, nothing written
        - a history of contracts and one beginning later, none moving, read in another order under
          the lock: written as decided
        - a contract that ends by its date between the decision and the lock: the clock alone moves
          nothing, and it is written as decided
        - under the lock, the contracts are read on its transaction, and before it beside any
        - a store that ignores runningFrom and hands out the whole history, a contract ended before
          the moment written meanwhile: written as decided, as over a store that honours it
        - an installation that keeps no contracts: what the decision stands on is the subscription
          and its bookings, as written
- `packages/nest/tests/a-plan-change-and-a-booking-take-one-lock.test.js`
    - a plan change and a booking for one tenant, one after the other
        - a change that asks while a booking holds the lock reads the add-on booked, is refused as
          changed, and writes nothing
        - a booking that asks while a change holds the lock reads the plan it wrote, and is refused
          where that plan holds the add-on
    - a scheduled change moved into another rhythm in another tab, while a write is decided
        - a change of plan: refused as changed, and nothing of it is written
        - a booking: decided again, and booked
    - the lock a change of plan is written under
        - is the tenant’s own: a booking of another tenant does not wait for a change that holds it
- `packages/nest/tests/a-plan-change-ends-the-add-on-it-includes.test.js`
    - the route ends the add-ons the plan includes at the moment it changes it
        - where the store fails on the second add-on, the first stays uncancelled, nothing of the
          change is written, and the request is refused with a code
    - a plan change and what the tenant writes meanwhile in another tab
        - DMS booked while the change to BUSINESS was decided: refused as changed, nothing of the
          change written, DMS runs
        - decided again, the change ends DMS with it, records the end, and its contract names no DMS
          running
        - scheduled: DMS booked while the downgrade was decided refuses it as changed, and nothing
          is scheduled
        - Archive moved onto its version with storage while the change was decided: refused, it runs
          on that version, nothing ends and nothing is recorded
        - Archive moved onto its version with storage once the lock read it, before its end:
          refused, it runs on that version, nothing ends and nothing is recorded
        - a change made now is written on the transaction that holds the lock
        - a downgrade is scheduled on the transaction that holds the lock
        - a change the store does not claim is refused as changed: nothing ends, nothing is
          recorded, no contract is written, nothing is charged
    - an activation ends the add-ons its plan includes
        - where the store fails on the second add-on, nothing of the activation stands: no plan, no
          end, no record, no contract, and the request fails with that error
- `packages/nest/tests/a-retirement-move-ends-the-add-ons-it-includes.test.js`
    - the move is decided before the lock and written under it
        - DMS ends with the move, decided once
        - a trial’s entitlements are dropped once its move is written
        - an add-on booked while the run decides is read under the lock: the move is decided again,
          and ends it
        - an add-on moved meanwhile onto a version the replacement does not hold whole runs on
        - an add-on moved meanwhile onto a version the replacement holds whole ends on that version
        - a contract written while the run decides is read under the lock: the move is decided again
        - where the add-ons move before every attempt, the move fails as moved, nothing is written,
          and the next run makes it
        - where an add-on is moved under the lock by a write that takes none, the move is decided
          again on the version it is on
    - the move and a booking for one tenant, one after the other
        - a move that asks while a booking holds the lock reads the add-on booked, and ends it
        - a booking that asks while the move holds the lock is decided again on the version it bound
    - a subscription the tenant moves off the version retired while the run moves it
        - ${what} once the run listed it is not moved
        - ${what} while the run decides is read under the lock, and is not moved
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - the move at the date
        - each tenant is moved under its own lock, and one whose store throws there leaves the next
          moved
- `packages/nest/tests/a-scheduled-change-is-made-under-the-lock.test.js`
    - the run decides a scheduled change and writes it under the lock
        - DMS ends with the change on its day, the contract names it, and the tenant’s entitlements
          are dropped once it is written
        - an add-on booked while the run decides is read under the lock: the run decides again, and
          ends it with the change
        - an add-on moved meanwhile onto a version the plan holds whole ends on that version
        - an add-on moved meanwhile onto a version the plan does not hold whole runs on
        - a contract written while the run decides is read under the lock: the run decides again,
          and the contract of the change begins after it
    - a scheduled change the run cannot write stays due, with nothing of it written
        - where the add-ons move before every attempt, the change stays due, recorded as moved, and
          the next run makes it
        - where a store fails while the add-ons end, the plan goes back with them, the change stays
          due, and the failure is recorded
        - where an add-on is moved under the lock by a write that takes none, nothing is written,
          and the next run decides it afresh
        - where the write claims nothing, nothing is written and nothing is recorded
        - where the contract cannot be written, the change and the end of DMS roll back with it, and
          it stays due
        - where a port the decision reads fails, the run logs it, the change stays due, and the
          entry blames no add-on
    - a change the subscriber schedules anew while the run makes it
        - scheduled for another plan once the run found it is not made as found; the next run makes
          the one scheduled now
        - a change left as no longer scheduled as found is said in the log, with what was found and
          what is scheduled now
        - scheduled in another rhythm once the run found it is not made in the rhythm found
        - withdrawn once the run found it is not made, and the next run finds nothing due
        - scheduled for another plan while the run decides is read under the lock, and is not made
          as found
        - scheduled in another rhythm while the run decides is read under the lock, and is not made
          in the rhythm found; the next run makes it
        - scheduled onto another version of the plan while the run decides is read under the lock,
          and is not made on the version found; the next run makes it
        - withdrawn while the run decides is read under the lock, and is not made
    - the run and a booking for one tenant, one after the other
        - a run that asks while a booking holds the lock reads the add-on booked, and ends it with
          the change
        - a booking that asks while the run holds the lock reads the plan it wrote, and is refused
          where that plan holds the add-on
    - the run takes one tenant’s lock at a time
        - each tenant’s change is its own transaction, and one that fails leaves the next made
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - ending a subscription at once
        - where the store fails, nothing of it stays, and a second attempt ends it at its own moment
        - is refused where the cancellation moved meanwhile, and no end is on record
- `packages/nest/tests/a-subscription-ended-at-once-is-written-with-its-record.test.js`
    - a subscription ended at once: what the months cost
        - with DMS, ${what}: 32 is credited
        - it answers the credit it was shown, and that is the one the account writes
        - one cancelled for 1 December already: it is brought forward
        - asked for twice at once: ended and credited once, the other refused, and again has ended
          already
    - a subscription ended at once: what moved between its decision and its write
        - ${what}: refused as changed with nothing written, and ended when it is asked for again
        - Signing booked while it ends: the booking is refused, and nothing is booked
        - a change of plan due on the day before: made first, refused, and ended as Business when it
          is asked for again
    - a subscription ended at once: a store that fails
        - at the ${place}${when}: nothing written, a billing run credits nothing, then ended,
          credited and told once
        - one that cannot bring a declared end forward: refused, before it as well, and it ends as
          declared
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - a switch and what the tenant writes meanwhile in another tab
        - DMS booked while the offer was being taken: refused as changed, the version and DMS stay
          as they are
        - a switch now and one waiting for the term are each written on the transaction that holds
          the lock
        - taken again, the switch ends DMS with it
        - DMS booked while an early switch to the replacement was being decided: refused as changed,
          the retired version stays
- `packages/nest/tests/an-activation-is-written-under-the-lock.test.js`
    - an activation and what another tab writes meanwhile
        - an offer concluded while the activation was decided: refused as changed, and nothing of it
          is written
        - activated again once the page reads the offer concluded, it is refused for the offer’s
          contract
        - an activation that asks while a booking holds the lock reads the add-on booked, is refused
          as changed, and writes nothing
        - a booking that asks while the activation holds the lock reads the plan it activated, and
          is refused where that plan holds the add-on
        - Archive moved onto its version with storage once the lock read it, before its end: it runs
          on that version, the activation stands and names it, and nothing is recorded for it
        - the activation is written on the transaction that holds the lock
- `packages/nest/tests/onboarding-subscription.test.js`
    - atomic path: the plan and the code are written on the transaction that holds the lock
- `packages/nest/tests/the-add-ons-chosen-at-onboarding-are-written-together.test.js`
    - the add-ons chosen at onboarding
        - where the subscription is no longer as activated — ${what} — none is booked
        - in a trial, the state and the window it kept are what it wrote
        - bound to another version of the plan meanwhile, they are judged beside that one
- `packages/nest/tests/the-plan-preview-sees-the-bookings.test.js`
    - an add-on booking that holds another whole, in a real container
        - the booking ends it at the moment the new add-on starts
    - the add-on route acts only on the bookings of the subscription it serves
        - its own booking it does reinstate
    - the add-ons chosen at onboarding, in a real container
        - are booked under the one lock the add-on routes take
        - are booked under that lock where the add-on routes are not mounted
        - end, on the lock's transaction, the add-on the one chosen holds whole

<!-- END proof -->

### SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today

🟢 💰 Whether the plan or another add-on already holds a feature of an add-on (`SC-BUN-075`) is asked
of what they are granted as: a feature that was replaced counts as the ones that replaced it, on the
terms of `SC-BUN-101`. A plan that names document management by its old key covers an add-on that
names it by the new one, and the other way round. A booking, the withdrawal of a cancellation, a
selection, a checkout offer, a change of plan or version, a retirement and the conversion of a trial
read it alike, so an add-on one of them ends is not one another sells.

Two versions of a plan or of an add-on are compared the same way, where a newer one is offered and
where an old one is retired: a version that renames a feature does not take it away, and the changes
a customer reads name the rename neither as a loss nor as a gain. A retirement told before the rename
reads so on the customer's page and in its reminder as well, and the record keeps what was told.

A rename released while a customer has an offer open can change its kind, and with it when the switch
applies and what is charged at once. Taking an offer may name the kind the page showed; where it is
another by now, the switch is refused with the offer as it stands.

Where it stops: the contract keeps the names it was concluded under, and an add-on that runs already
ends only where one of these steps weighs it. Concluding the same offer again ends no add-on its
contract names on a line. What publishing a version asks an operator is SC-PLAN-032.

_Source:_ `docs/guides/change-the-feature-vocabulary.md` · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-concluded-offer-and-the-add-ons-beside-it.test.js`
    - concluding an offer that includes a running add-on whole
        - ends it where the offer names its feature by the key it had before, and names it beside
          the offer where nothing was replaced
    - concluding again, once the conclusion stands
        - leaves alone an add-on the contract names and charges, once its feature replaces one of
          the offer’s
- `packages/nest/tests/a-contract-that-has-not-begun-follows-the-add-ons.test.js`
    - a booking the contract cannot take in is refused, with nothing written, and the preview says so
        - where the plan of the contract holds it under the name it had before
- `packages/nest/tests/a-covered-add-on-is-not-booked.test.js`
    - a sign-up choosing add-ons together
        - books, of two that bring one feature under two names, the one the browser charges for
- `packages/nest/tests/a-newer-add-on-version-is-taken.test.js`
    - the switch goes ahead only while the version shown is still the offer
        - an offer of another kind than the one shown is refused, carrying the offer as it stands
- `packages/nest/tests/a-retirement-reminds-once.test.js`
    - a reminder of a retirement told before one of its features was replaced
        - names the price alone, and the feature by its new key
        - is not sent where the price stays: the subscriber loses nothing
- `packages/nest/tests/a-trial-that-ran-out-is-converted-by-the-application.test.js`
    - an add-on the plan paid for includes whole
        - ends where the plan names its feature by the key it had before, and is charged where
          nothing was replaced
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - a newer version that renames a feature and brings another, dearer by 3.00
        - is taken at once, for 1.50 of the fifteen days left
        - is refused where the page showed one that waits for the end of the term, and taken as what
          it is
        - takes the feature away where nothing was replaced, and waits for the end of the term
- `packages/nest/tests/a-version-that-renames-a-feature-takes-nothing-away.test.js`
    - a subscriber left on the version that names the feature by its old key is granted it by the
      new one
    - the retirement of an add-on version whose replacement renames a feature names the price alone
    - an add-on retirement told before the feature was replaced reads as changing the price alone
- `packages/nest/tests/an-add-on-booking-switches-before-its-date.test.js`
    - a replacement the plan and the other add-ons came to hold whole after the notice
        - is refused where the plan names a feature of it by its old key, and goes through where
          nothing was replaced
- `packages/nest/tests/an-add-on-is-booked-only-beside-what-it-needs.test.js`
    - the booking and its preview, as their module composes them
        - ask the entitlements what the features go by today
- `packages/nest/tests/an-add-on-is-weighed-by-the-names-of-today.test.js`
    - an add-on the plan or another add-on holds under another name is not sold
        - the plan names the feature by its old key, the add-on by the new one
        - the plan names it by the new key, the add-on by the old one
        - another add-on running names it by the old key, and is named
        - an add-on that brings more is sold for 7.50, and the hint names what is held twice by its
          name of today
        - of a feature split in two, the part that has code is held, and the one planned only is
          sold as before
        - a cancellation of it is not undone beside the plan that holds it
        - where nothing was replaced, two keys are two features: it is sold for 7.50
    - a plan change ends the add-on its plan holds under another name
        - made now: 25.00 for the plan, 7.50 credited, 17.50 left to pay, and nothing said to be new
        - once made, the add-on has ended and is credited, the contract keeps the names it was
          concluded under, and it is not sold again
        - scheduled for the end of the term: the add-on is named as ending, nothing is credited, and
          the run ends it on the day
        - an add-on switching to a version that renames the feature keeps it, and the add-on it
          holds ends: 7.50 credited
        - from a plan that names the feature by its old key to one that names it by the new one,
          nothing is lost and nothing gained
        - where nothing was replaced, the change ends nothing and brings the feature as new: 25.00
- `packages/nest/tests/an-add-on-version-held-on-its-date-ends.test.js`
    - ${what}, onto a version the plan of its date and the other add-ons hold whole
        - ends it where the plan names the feature the version brings by its old key, and moves it
          where nothing was replaced
- `packages/nest/tests/an-offer-sells-no-add-on-the-tenant-already-holds.test.js`
    - an offer is not concluded with an add-on the tenant already holds
        - where it was made before the feature it brings was renamed: 64.00 offered, and nothing
          written
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the preview of a retirement
        - of a version whose replacement renames a feature names the price alone, to the operator
          and to the subscriber
    - a retirement announced before one of its features was replaced
        - reads on the tenant’s page as changing the price alone, and stays on record as told
        - goes out late by the names of the day it is sent
- `packages/nest/tests/coverage-is-weighed-by-todays-names.test.js`
    - the rule of what an add-on duplicates
        - is asked by today’s names alone: no other file takes it from core
        - is asked there, for each question the platform has
        - is found wherever a source takes it, under whatever name
        - leaves out only what core still exports
- `packages/nest/tests/entitlement-service.test.js`
    - EntitlementService — the names features go by today
        - follow a chain of replacements to its end, and stay as they are when asked again
        - keep the old one while its only successor has no code yet
        - are answered from the catalogue the caller has read, and read it once otherwise
        - are those written, without reading the catalogue, where nothing was replaced or no code
          was scanned
- `packages/nest/tests/the-catalogue-quotes-what-the-contract-takes.test.js`
    - an add-on the catalogue marks as lacking a feature, and the offer of it
        - an add-on the plan holds under another name is included on the page, and refused as
          covered
        - of two add-ons that bring one feature under two names, the page and the offer keep the
          same one
- `packages/nest/tests/what-weighs-an-add-on-is-given-the-names-of-today.test.js`
    - an installation with every feature on
        - gives ${name} the entitlements to ask
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - taking an offer sends the kind of offer the page showed
- `packages/ui-vue/tests/use-tenant-subscription-bundles.test.js`
    - useTenantSubscriptionBundles
        - acceptVersionOffer() sends the kind of offer the page showed

<!-- END proof -->

### SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it

🟢 💰 Where a tenant takes the early switch to the replacement of their plan's version (`SC-SUB-059`)
and an add-on that runs on costs more beside it, the contract holds the difference as a discount
line of its own for that booking. It comes off every period of the booking that starts before the
date the subscriber was told, and off none that starts on it or after: with an add-on at 12 beside
the plan at 49 and 20 beside the one at 99, switched on 16 November for 1 February, December and
January cost 61 and February 119. The confirmation says for each such add-on what it keeps costing,
up to which day, and what it costs from then. A year that starts before the date is held whole. A
promotion on the add-on comes off first, and both together take no more than the period costs. Where
the add-on moves to another version before that date, by its own retirement or by a switch the
tenant scheduled, the difference is worked out anew for that version, so the add-on costs what it
would have cost without the early switch, also for the rest of a period such a switch falls in. A
newer version that costs no more, which the tenant takes at once and which is offered as costing
nothing (`SC-BUN-107`), costs no more than what is held. Where the add-on costs less beside the
replacement, that price applies from its next period.

Where it stops: the price is held beside the replacement and for that booking. Another plan, a
dearer version the tenant takes at once, another rhythm and a later booking of the same add-on cost
what they are shown at. An add-on that costs no more beside the replacement, on the day of the
switch or on a version it moves to since, has no price held, and neither has a dearer version it
moves to after that. While the price is held, the early switch of that add-on's own retired version
is not open. Nor is the plan's, where the replacement is another plan, while an add-on has a price
held by its own early switch.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - the early switch to a retired version’s replacement, against PostgreSQL
        - beside two add-ons that cost more there: each keeps its price until the date, and a second
          run writes nothing
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - the early switch to a retired version’s replacement, against PostgreSQL
        - beside two add-ons that cost more there: each keeps its price until the date, and a second
          run writes nothing
- `packages/nest/tests/an-early-switch-holds-the-price-of-an-add-on.test.js`
    - what an add-on costs that is dearer beside the replacement
        - ${what}: ${charged.join(' / ')} switched early
        - ${what}: ${without.join(' / ')} moved on the date
        - followed by a change to ECO on 5 December, Scan costs 12 beside it and nothing is held
        - ${what}: charged the same
    - an add-on in a rhythm of its own, or of the plan
        - Scan by the year, whose year begins before the date, costs 120: ${how}
        - a year of Scan that begins ${when}: ${december}
        - a date in the middle of a month holds the month it falls in
        - the plan by the year from 1 December, ${what}: ${charged.join(' / ')} ${how}
    - what is held, and for which booking
        - the contract of the switch names each price on a line of its own, and a run writes none
          again
        - a contract written beside the switch, for an add-on booked since, holds it on
        - Scan cancelled ${when}, and kept after all, costs 12 until the date
        - Scan booked again after it ended costs what the booking shows: 20
        - a version the tenant takes themselves costs what it was offered at, and nothing is held on
        - a newer version that costs ${what}, taken on 5 December, keeps the price held
        - a month due before the switch and charged after it costs what it cost then
    - what the subscriber is told before they switch
        - ${what}: ${JSON.stringify(said)}
        - a replacement of the same plan holds no price of an add-on
        - the refusal of a switch that ends other add-ons names the prices as they stand
    - the other early switch, while one holds the price of an add-on
        - that of Scan is closed until the date, and open from it
        - that of Warehouse, whose price it does not hold, stays open
        - that of the plan is closed while Scan keeps its price by its own
        - that of a replacement of the same plan stays open: 61 until the date, 66 from it
        - that of the plan is open again once Scan has ended
- `packages/nest/tests/the-time-since-a-retirements-date-is-charged-where-no-move-came.test.js`
    - an early switch leaves no move to come: another plan before the date costs what it would have
- `packages/ui-vue-tenant/tests/component/a-retired-version-is-announced-beside-the-plan.test.ts`
    - what switching early holds of the add-ons’ prices, asked before it is confirmed
        - says ${what}
        - writes the name of an add-on as it is, whatever stands in it
        - says nothing where none is held, nor by a server that does not state it

<!-- END proof -->
