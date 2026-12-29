---
title: Cancelling
---

Cancelling is the part of a subscription a customer is most likely to dispute, so the rules are
written to be defensible rather than convenient. Two of them read backwards at first: a
cancellation may always be declared even when it cannot take effect soon, and a cancelled
subscription keeps everything until its date arrives.

### SC-CANC-001 — A cancellation may always be declared

🟢 The rules govern when it takes effect, not whether it may be made. A tenant is never told they may
not leave.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - with no notice period, which is the default
        - a cancellation lands at the end of the term
        - the last day of the term is still in time
- `packages/nest/tests/a-read-only-tenant-may-still-leave.test.js`
    - a read-only tenant leaving
        - is let through declaring the cancellation of its subscription, an invoice unpaid
          notwithstanding

<!-- END proof -->

### SC-CANC-002 — A cancellation takes effect at the later of the period end and the commitment

🟢 💰 They coincide unless a notice period has pushed one past the other.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - with no notice period, which is the default
        - a cancellation lands at the end of the term
        - the last day of the term is still in time
    - when the term and the period disagree
        - the later of the two decides
        - a subscription with no term at all falls back to the period

<!-- END proof -->

### SC-CANC-040 — A cancellation lands by the subscription it finds when it is written

🟢 💰 A tenant cancels in the second its period is renewed. It had been shown 10 June, and the
renewal opens and charges 10 June to 10 July: recorded for 10 June, the cancellation would end the
subscription before a month the tenant has paid for. So the tenant's cancellation is decided on the
subscription, its running add-ons and its contracts in force or beginning later, and written under
the lock on the subscription while they still stand as it was decided on. Where one of them moved —
a renewal, a checkout offer concluded, a change of plan, a commitment or a trial an operator gave
another end —, it is decided again: the tenant is asked again with the date that now applies where
its page showed another one, and the cancellation lands on that date where the page showed none. A
renewal that comes second waits for it, and nothing from the day it lands on is charged. Where the
subscription moves before each of three decisions, nothing is recorded and the tenant is told that
it changed. Where it stops: a retirement announced while the cancellation is decided is not waited
for, and a subscription store that leaves the period, the trial or the commitment out of the record
the lock compares lets a move of it go unseen.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-cancellation-lands-in-the-period-it-finds.integration.test.js`
    - a cancellation lands by what it finds when it is written, against PostgreSQL
        - a renewal in between, the old end on the page: the tenant is asked again with the end of
          the period it was charged for
        - a renewal in between, no date shown: the cancellation lands at the end of the last period
          charged
        - declared at the very moment the period ends, a renewal in between: nothing ends on the
          spot
        - the cancellation first: the renewal waits, and charges nothing from the day it lands
        - an offer concluded in between: the notice of its contract is the one owed
        - ${moved.what} in between decides where it lands
        - a subscription that moves at every decision is not cancelled, and the tenant is told that
          it changed
        - two cancellations at once: the second waits, and answers what the first recorded
- `packages/adapter-prisma/tests/integration/a-cancellation-lands-in-the-period-it-finds.integration.test.js`
    - a cancellation lands by what it finds when it is written, against PostgreSQL
        - a renewal in between, the old end on the page: the tenant is asked again with the end of
          the period it was charged for
        - a renewal in between, no date shown: the cancellation lands at the end of the last period
          charged
        - declared at the very moment the period ends, a renewal in between: nothing ends on the
          spot
        - the cancellation first: the renewal waits, and charges nothing from the day it lands
        - an offer concluded in between: the notice of its contract is the one owed
        - ${moved.what} in between decides where it lands
        - a subscription that moves at every decision is not cancelled, and the tenant is told that
          it changed
        - two cancellations at once: the second waits, and answers what the first recorded
- `packages/nest/tests/a-cancellation-lands-in-the-period-it-finds.test.js`
    - a cancellation lands by what it finds when it is written
        - a renewal in between, the old end on the page: the tenant is asked again with the end of
          the period it was charged for
        - a renewal in between, no date shown: the cancellation lands at the end of the last period
          charged
        - declared at the very moment the period ends, a renewal in between: nothing ends on the
          spot
        - the cancellation first: the renewal waits, and charges nothing from the day it lands
        - an offer concluded in between: the notice of its contract is the one owed
        - ${moved.what} in between decides where it lands
        - a subscription that moves at every decision is not cancelled, and the tenant is told that
          it changed
        - two cancellations at once: the second waits, and answers what the first recorded
- `packages/nest/tests/a-tenant-acts-while-their-change-is-due.test.js`
    - a cancellation while a change is due
        - the due one is made, and the day the account shows is the one it lands on
        - a page drawn before its date is refused with the day that applies
        - where the page showed the day it lands on after the change too, it goes through at once
        - one that names no day is never refused
        - where ${why}, it lands on that day all the same
        - with an add-on ${what} since its date, it owes the notice of the contract the change
          leaves
        - having agreed to ${what} as they scheduled it, it owes that
        - two at the same moment declare one cancellation after one change
        - one the port does not name yet, or that nothing ever makes
        - one the port describes otherwise is recorded, and it lands on the day shown
        - in the last millisecond of a period, it lands at its end, whatever time it is once the
          change is made
        - where ${which}
        - before its date it lands on it, settles it, and asks nothing
        - in a trial, whose change its conversion makes, it asks nothing

<!-- END proof -->

### SC-CANC-041 — A subscription's end lands on the contract that runs, not on one replaced meanwhile

🔵 _(Superseded on 2026-12-29 by `SC-CANC-047`.)_ A tenant cancels for 31 October while the operator
carries a renamed feature into its contract, which writes a successor of it. Written into the
contract just replaced, the end would leave the successor running for good: the tenant could not
come back after 31 October until an operator ended that contract by hand, and would never be
deleted. So an end is written only into a contract that runs. One that was replaced keeps the end
its successor gave it, and the successor is ended where the subscription ends. A successor that
begins after the subscription had already ended ends as it begins: it was never in force, and the
register and the record say so. A change of plan or of an add-on that read the subscription before
it was cancelled, and writes its contract after, writes the end the subscription has by then. Where
the contract is replaced again at each attempt, the end is refused and logged rather than taken for
written. Where it stops: without a transaction runner an end can fall between the two writes of a
successor, and then finds neither contract; a first contract written for a subscription ended at
once in between carries the end its caller read; and a contract replaced by a successor that began
after the end keeps the successor's start as its end, a moment after the subscription's.

_Source:_ #339

### SC-CANC-047 — A subscription's end lands on the contract that runs, not on one replaced meanwhile

🟢 A tenant cancels for 31 October while the operator carries a renamed feature into its contract,
which writes a successor of it. Written into the contract just replaced, the end would leave the
successor running for good: the tenant could not come back after 31 October until an operator ended
that contract by hand, and would never be deleted. So an end is written only into a contract that
runs. One that was replaced keeps the end its successor gave it, and the successor is ended where
the subscription ends. A successor that begins after the subscription had already ended ends as it
begins: it was never in force, and the register and the record say so. A change of plan or of an
add-on that read the subscription before it was cancelled, and writes its contract after, writes the
end the subscription has by then; where that contract is the tenant's first, `SC-SUB-063` says
whether it is written at all. Where the contract is replaced again at each attempt, the end is
refused and logged rather than taken for written. Where it stops: without a transaction runner an
end can fall between the two writes of a successor, and then finds neither contract; and a contract
replaced by a successor that began after the end keeps the successor's start as its end, a moment
after the subscription's.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-end-lands-on-the-contract-that-runs.integration.test.js`
    - a contract ended while a successor takes its place, against PostgreSQL
        - ${way} between the read and the end ${when}: the successor is ended
        - ${way}, its transaction open when the contract is ended ${when}: the end waits, and the
          successor is ended
        - ${way} over a contract ended ${when} since it was read: no successor outlives the end
        - ${way} ${moment} an end at once, before its contract is read: the successor ends as it
          begins
        - a successor at every attempt refuses the end, and the contracts replaced keep theirs
- `packages/adapter-prisma/tests/integration/an-end-lands-on-the-contract-that-runs.integration.test.js`
    - a contract ended while a successor takes its place, against PostgreSQL
        - ${way} between the read and the end ${when}: the successor is ended
        - ${way}, its transaction open when the contract is ended ${when}: the end waits, and the
          successor is ended
        - ${way} over a contract ended ${when} since it was read: no successor outlives the end
        - ${way} ${moment} an end at once, before its contract is read: the successor ends as it
          begins
        - a successor at every attempt refuses the end, and the contracts replaced keep theirs
- `packages/nest/tests/a-successor-replaces-the-contract-in-force.test.js`
    - a plan change beside another writer
        - a change that read the subscription before its cancellation writes a contract that ends
          with it
        - and one that read a later end writes the end the subscription has
- `packages/nest/tests/an-end-lands-on-the-contract-that-runs.test.js`
    - a contract ended while a successor takes its place
        - ${way} between the read and the end ${when}: the successor is ended
        - ${way} without a transaction runner, between the read and the end ${when}: the successor
          is ended
        - ${way} over a contract ended ${when} since it was read: no successor outlives the end
        - ${way} ${moment} an end at once, before its contract is read: the successor ends as it
          begins
        - a contract that begins after the end, and replaced none, is left as it is
        - a successor at every attempt refuses the end, and the contracts replaced keep theirs
- `packages/nest/tests/subscription-contract-service.test.js`
    - SubscriptionContractService
        - terminate › answers a contract replaced since it was read as changed, for the caller to
          read again, and leaves its end
        - terminate › answers a contract another end closed since it was read as already closed,
          that end standing
        - terminate › refuses a caller an end at the start, which names no moment the contract ran
          to
        - terminate › as it begins, for a successor its subscription ended before › ends it at its
          start, terminated: in force on no day
        - terminate › as it begins, for a successor its subscription ended before › answers another
          tenant's contract as one that does not exist, and asks the store nothing
        - terminate › as it begins, for a successor its subscription ended before › refuses one
          already read as closed, as an end of it is
        - terminate › as it begins, for a successor its subscription ended before › answers one
          replaced since it was read with null, and leaves its end
- `packages/ui-vue/tests/component/subscriber-record-shows-the-contracts.test.ts`
    - the subscriber's record shows its contracts
        - a contract ended as it began, its subscription over before it, says why it was never in
          force

<!-- END proof -->

### SC-CANC-043 — A cancellation settles a scheduled change that would begin nothing

🟢 💰 A change is not made where the subscription ends by its date: no day of the new plan is left.
Nor is one from the month into the year where the subscription ends before that first year would. A
tenant who cancels after the date leaves at the end of that year (`SC-CHG-051`), so it comes to that
only where the end was declared before the date and falls after it, as where the application's own
minimum term ends inside a period; where the subscription ends at once, while a feature it holds is
withdrawn (`SC-CANC-024`) and the change cannot be made first; or by a write of the application's
own. On 49 a month, ended in December for 1 January, the tenant pays December at 49 and no year at
490, and keeps the plan they pay for up to the end. Every other change is made, also after the
subscription has ended, since the days from its date to the end were the new plan's and are charged
at its price.

_Source:_ #339 (decided 2026-12-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-settles-a-change-into-a-longer-rhythm.test.js`
    - an end beside a change into the year
        - ${what}, with the month: that month is charged as it ran, and no year
        - of a smaller plan, settled: the subscriber keeps what they pay for up to the end
    - where the row and the installation count in different zones
        - the plan the change brings is granted from its date, before the run made it
    - where the line between settled and made runs
        - a cancellation a millisecond before the first year ends settles the change
        - one as that year ends does not: it is the end the year was bought for
        - a change into ${what} is made, though the end comes within its first period
- `packages/nest/tests/a-tenant-acts-while-their-change-is-due.test.js`
    - an end at once while a change is due
        - a change into the year is settled by the end, which names December at the monthly price
          and charges it itself
- `packages/nest/tests/the-account-waits-for-a-change-that-is-due.test.js`
    - a cancellation that takes effect while a scheduled change is still due
        - ${when}, it settles the change: nothing is charged or concluded from there
        - a month after the date, the change is made ${name}: the month costs the month's price, and
          the subscription stays ended
        - an add-on booked in that month is charged with it, and nothing after the end

<!-- END proof -->

### SC-CANC-003 — A tenant cannot end a subscription on the spot

🟢 The tenant-facing route offers no immediate termination. Ending a contract on the spot is an
operator's act, through the operator's own path.

_Source:_ #212

### SC-CANC-004 — Where nothing is left to run, the cancellation lands now, never in the past

🔵 _(Superseded on 2026-12-25 by `SC-CANC-042`.)_ Deferring to a period end that has already gone
would report a date the reader has to reason about backwards.

_Source:_ release 1.0.0-rc.6

### SC-CANC-042 — Where nothing is left to run, the cancellation lands now, not on a day gone by

🔵 _(Superseded on 2026-12-27 by `SC-CANC-045`.)_ Deferring to a period end that has already gone
would report a date the reader has to reason about backwards.

Where it stops: the last day to cancel counts in full (`SC-CANC-035`). Where no notice is owed and a
plan change is scheduled for the end of the term, a cancellation declared later on that same day
lands on that end, some hours back. Landing now, it would come after the change and buy a period of
the plan the tenant is cancelling before it began.

_Source:_ release 1.0.0-rc.6 · #339 (decided 2026-12-25)

### SC-CANC-045 — Where nothing is left to run, the cancellation lands now, not on a day gone by

🟢 💰 Deferring to a period end that has already gone would report a date the reader has to reason
about backwards.

Where it stops: the last day to cancel counts in full (`SC-CANC-035`). Where no notice is owed, a
cancellation declared later on the day a period ended lands on that end, some hours back, as long
as nothing has opened or charged the next period yet: neither the renewal, nor a plan change
scheduled for that end, nor a change that charged that period and was then refused (`SC-PRIC-153`).
With a month that ended at 14:00 on 1 December, one declared at 15:00 ends the subscription at
14:00, and December is never charged; from 2 December on the next month runs (`SC-CANC-044`).
Landing later, it would buy a whole period, a year where the plan is paid by the year, of a plan the
tenant is cancelling on its last day. Where an add-on was booked since that end and no plan change
was due on it, the cancellation lands now as well: the add-on is charged from its booking on, so the
subscription is not over before it. The plan's next period is never charged then either.

_Source:_ release 1.0.0-rc.6 · #339 (decided 2026-12-27)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-before-a-late-renewal-lands-as-after-one-on-time.test.js`
    - cancelled an hour after the date of a change asked for in between
        - ${what}, ${when}: ends on that date, December paid once
    - a subscription cancelled on the last day of a period no renewal has followed
        - ${what}, ${after}: ${ends.toISOString().slice(0, 10)}, ${plan}
        - after a downgrade asked for that same afternoon: the period that ended, and the change is
          never made
        - ${what} since the period ended: ${ends.toISOString()}, ${JSON.stringify(charged)}
- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - when nothing is left to run
        - a term already past lands the cancellation now
        - no dates at all is the same answer
- `packages/nest/tests/a-cancellation-writes-what-it-decided.test.js`
    - a cancellation with nothing left to run
        - ends the subscription instead of leaving it active
        - and the date it lands on is the declaration itself
- `packages/nest/tests/a-charge-before-a-change-meets-a-cancellation.test.js`
    - a change that charges the next month while a cancellation is decided
        - the tenant leaves at the end of the month charged
        - a page that showed the earlier end is asked again
        - an add-on booked since keeps the end that booking set, and is decided once
- `packages/nest/tests/a-contract-ends-when-the-subscription-does.test.js`
    - a cancellation that lands at once
        - ends the contract now, status and all
- `packages/nest/tests/a-tenant-acts-while-their-change-is-due.test.js`
    - a cancellation on the last day of the period a change follows
        - ${when}, it lands at the end of the period, and the change is never made
        - ${when}, it lands at the end of the year the change began
- `packages/nest/tests/every-way-a-tenant-meets-the-end.test.js`
    - a tenant still waiting on sales
        - cancels immediately, because nothing was ever committed
        - and one that did get a period keeps it
- `packages/nest/tests/the-last-day-to-cancel-counts-in-full.test.js`
    - without notice, the last day of a term no renewal has followed yet
        - ${what}: ${expected.slice(0, 10)}
    - the last day of a term a scheduled change was to follow
        - is in time until midnight, and lands where the term ended; the next day the month that
          runs counts
        - is not the last day to cancel where notice is owed
        - is the term’s own for a change scheduled before its end or past it, and counts in no trial

<!-- END proof -->

### SC-CANC-005 — There is no notice period until an installation names one

🟢 💰 Every installation states both numbers in `config/saas.yaml`, and one that states neither does
not start. Zero is what most should write: a cancellation declared on the last day of a period then
still takes effect at the end of that period, which is the reading a customer expects and the one
that generates no disputes. It is written down rather than defaulted, because a notice period is a
commercial decision and an unwritten one is a decision nobody made.

_Source:_ #212 · #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-before-a-late-renewal-lands-as-after-one-on-time.test.js`
    - a subscription cancelled before a late renewal
        - ${when}, ${name}: ends on ${ends.toISOString().slice(0, 10)}, ${plan}
        - with an add-on beside it, ${name}: both pay the month that runs, once
- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - with no notice period, which is the default
        - a cancellation lands at the end of the term
        - the last day of the term is still in time
- `packages/nest/tests/the-last-day-to-cancel-counts-in-full.test.js`
    - without notice, the last day of a term no renewal has followed yet
        - ${what}: ${expected.slice(0, 10)}

<!-- END proof -->

### SC-CANC-006 — A notice period belongs to a rhythm, not to an installation

🟢 💰 One number could not be right for both. A fortnight of notice on a yearly contract is unusual;
three months on a monthly one is void against a consumer in Germany. Each rhythm is configured
separately, and neither inherits the other — inferring one from the other would be inventing a
term. A configuration naming only one of them is therefore refused rather than read as zero for
the other; see
[SC-CFG-017](#sc-cfg-017--a-required-setting-is-required-member-by-member-not-as-a-block).

_Source:_ #230 · #217 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-notice-period-fits-its-cycle.test.js`
    - which of the two numbers applies
        - a monthly subscription is owed the monthly notice
        - a yearly subscription is owed the yearly notice
        - an explicit zero is a zero, not an absence

<!-- END proof -->

### SC-CANC-007 — The rhythm that decides the notice is the subscription's, not the plan's

🟢 💰 A customer on a yearly subscription is owed the yearly notice, even where the same plan is also
sold monthly.

_Source:_ `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-notice-follows-the-contracts-rhythm.test.js`
    - a notice follows the rhythm of the contract
        - one plan, two contracts, two deadlines
        - the yearly contract is owed the longer of the two
- `packages/nest/tests/a-notice-period-fits-its-cycle.test.js`
    - which of the two numbers applies
        - a monthly subscription is owed the monthly notice
        - a yearly subscription is owed the yearly notice
        - an explicit zero is a zero, not an absence

<!-- END proof -->

### SC-CANC-025 — A cancellation is judged by the notice period its contract recorded

🔵 _(Superseded on 2026-10-22 by `SC-CANC-026`.)_
💰 A contract records the days of notice of its rhythm as
`config/saas.yaml#tenantBilling.cancellationNoticeDays` names them when it is concluded or changed,
and a cancellation of it is judged by those days, never by what the file names since: the
confirmation the subscriber keeps names the notice period (`SC-AUD-016`), and a file changed later
does not move the day a cancellation lands. Where the installation keeps no contracts, or no
contract is in force — nothing was confirmed —, the file's days for the subscription's rhythm
decide (`SC-CANC-007`).

_Source:_ #334 (decided 2026-10-18)

### SC-CANC-026 — A cancellation is judged by the notice period the subscriber agreed to

🔵 _(Superseded on 2026-12-29 by `SC-CANC-048`.)_
💰 A contract records the days of notice of its rhythm as
`config/saas.yaml#tenantBilling.cancellationNoticeDays` names them when the subscriber concludes or
changes it — a plan change, a booking, a switch they take. A change they schedule records the days
of the rhythm it ends in when they schedule it, and the contract written when it takes effect
records those, unless, in the same rhythm, they agreed to later days since. A successor the operator
or the platform writes without them — a feature withdrawal's reductions, a refresh, a retirement's
move at its date — keeps the days of the contract it replaces, in the same rhythm. A cancellation is
judged by the days of the contract in force, never by what the file names since: the confirmation the
subscriber keeps names the notice period (`SC-AUD-016`), and neither a file changed later nor a
change the subscriber did not make moves the day a cancellation lands. Where the installation keeps
no contracts, or no contract is in force — nothing was confirmed —, the file's days for the
subscription's rhythm decide (`SC-CANC-007`).

_Source:_ #334 (decided 2026-10-18; successors decided 2026-10-22)

### SC-CANC-048 — A cancellation is judged by the notice period the subscriber agreed to

🟢 💰 A contract records the days of notice of its rhythm as
`config/saas.yaml#tenantBilling.cancellationNoticeDays` names them when the subscriber concludes or
changes it — a plan change, a booking, a switch they take. A change they schedule records the days
of the rhythm it ends in when they schedule it, and the contract written when it takes effect
records those, unless, in the same rhythm, they agreed to later days since. A successor the operator
or the platform writes without them — a feature withdrawal's reductions, a refresh, a retirement's
move at its date — keeps the days of the contract it replaces, in the same rhythm. A cancellation is
judged by the days of the contract in force, never by what the file names since: the confirmation
the subscriber keeps names the notice period (`SC-AUD-016`), and neither a file changed later nor a
change the subscriber did not make moves the day a cancellation lands. While the contract of an
activation is still to be written, the days that activation agreed to decide, also beside an earlier
contract in force: they are the ones the contract written later records (`SC-CHG-057`). Where the
installation keeps no contracts, or neither is there — nothing was confirmed —, the file's days for
the subscription's rhythm decide (`SC-CANC-007`).

_Source:_ #334 (decided 2026-10-18; successors decided 2026-10-22), #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-bundle-booking-row-becomes-a-record.test.js`
    - a bundle booking row becomes a record
        - what was agreed by the booking and by the switch it scheduled is read from their columns
- `packages/core/tests/a-version-of-the-terms-is-kept-as-it-was-agreed.test.js`
    - what a scheduled change or a booking recorded as agreed
        - is read back as it was written, its terms none where none were named
        - is nothing where none was recorded, columns absent or null alike
        - ${what} stops the read, naming whose it is
        - is written in the columns of a scheduled change and of a booking, all null for none
- `packages/core/tests/canonical-rows-become-records.test.js`
    - a contract row becomes a contract record
        - its days of notice read as they were recorded, none included
        - when its terms were agreed reads as it was recorded, and a moment that is none stops the
          read
- `packages/nest/tests/a-booking-fits-every-plan-ahead.test.js`
    - a booking on a subscription set to move to another plan
        - records what booking it agrees to: the terms named and the notice of the plan’s rhythm
- `packages/nest/tests/a-contract-records-its-notice-period.test.js`
    - a contract records the notice period it is written with
        - concluded ${rhythm}, it records the days the file names for that rhythm
        - a successor records what the file names when it is written, and the contract it replaces
          keeps its own
        - a successor in another rhythm records the days of that rhythm
        - the start is refused without the settings it records them from, naming the setting
    - a cancellation is judged by the notice period its contract recorded
        - a contract that recorded fourteen days lands at this period end, though the file names
          ninety since
        - a contract that recorded ninety days is moved a period, though the file names fourteen
          since
        - a yearly subscription is held to its contract too, not to the yearly number of the file
        - without a contract in force, the file names the notice, as where no contracts are kept
        - the contract asked is the tenant’s own, in force when the cancellation is declared
    - the cancellation reads the contracts whichever module writes them
        - where tenant billing freezes them
        - where a checkout offer concludes them from the bundle, and no other module writes them
        - where a module beside tenant billing writes them, and nothing freezes them
        - where the store is named ${where} and not in the bundle
        - nowhere the installation keeps no contracts
- `packages/nest/tests/a-newer-add-on-version-is-taken.test.js`
    - one that takes something away is scheduled for the end of the booking’s term
        - with what scheduling it agrees to: the terms named and the notice of the plan’s rhythm,
          now
- `packages/nest/tests/a-reduction-is-written-into-the-contract.test.js`
    - the successor the reductions are written into
        - keeps the terms and the notice the subscriber agreed to, whatever the file names since
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - an add-on is charged even where writing its contract failed
        - the contract it writes records the latest of what the missed bookings were agreed under
- `packages/nest/tests/a-successor-records-what-the-subscriber-agreed-to.test.js`
    - a change the subscriber makes now
        - records what the file names now, whatever the contract it replaces recorded
    - a successor the operator or the platform writes
        - keeps what the contract it replaces records, the moment it was agreed included
        - in either spelling of the same rhythm
        - is refused in another rhythm, whose days of notice the contract does not hold
        - with no contract to keep from, records what the file names
    - a change the subscriber scheduled, written when it takes effect
        - records what they agreed to then, though the file names newer since
        - and so where the contract in force was agreed at the same moment
        - gives way to newer terms the subscriber agreed to since, with their notice
        - and, where the change moves the rhythm, to the newer terms with the notice of the rhythm
          it was scheduled in
        - with no contract in force, records what they agreed to then
- `packages/nest/tests/a-switch-taken-for-a-term-end-is-made.test.js`
    - the contract a switch taken for the end of the term is made in
        - records what the subscriber agreed to when they took it, and the schedule goes with it
- `packages/nest/tests/a-tenant-acts-while-their-change-is-due.test.js`
    - a cancellation while a change is due
        - with an add-on ${what} since its date, it owes the notice of the contract the change
          leaves
        - having agreed to ${what} as they scheduled it, it owes that
- `packages/nest/tests/a-version-offer-is-taken.test.js`
    - one that takes something away is taken at the end of the term
        - with what taking it agrees to: the terms named and the notice of its rhythm, now
- `packages/nest/tests/an-operator-carries-a-vocabulary-into-running-contracts.test.js`
    - a refresh keeps what the subscriber agreed to
        - ${mode}, with the version of the terms and the days of notice of the contract it replaces
- `packages/nest/tests/pending-plan-materialization.test.js`
    - the contract a scheduled change ends in records what was agreed when it was scheduled, read
      before the write clears it
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - what the subscriber agreed to, on a contract a change writes
        - ${what} ${said}
- `packages/nest/tests/the-server-decides-when-a-change-lands.test.js`
    - a scheduled change records what scheduling it agrees to
        - the version of the terms named, the days of notice of the rhythm it lands in, and when
- `packages/nest/tests/the-terms-are-a-version-and-a-file.test.js`
    - a contract records the version of the terms the subscriber agreed to
        - a successor the operator writes keeps the version and the days of notice of the contract
          it replaces
        - and refuses to keep the days of one rhythm in a contract of another, writing nothing
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a contract records the notice period it was concluded with
        - gives each contract the notice period of its rhythm, and comes out with the column
          required and checked
        - ends with the shape the reference schema has, nullability and check included
        - a second run needs neither number, and leaves every contract as the first one did
        - with ${what} set it refuses, saying how to set them, and fills nothing
        - a number that is ${what} stops it, and fills nothing
        - takes as many days as the column holds, the file setting no ceiling
        - more days than the column holds stop it, naming the ceiling, and fill nothing
        - a contract whose snapshot names no rhythm stops it, named, and nothing is filled
        - a table without contracts needs neither number, and comes out required
        - a role row-level security hides contracts from stops it, naming the table and the role

<!-- END proof -->

### SC-CANC-008 — No upper limit is placed on a notice period

🟢 The platform does not know whether an installation serves consumers or businesses, so the number
is the operator's to choose and the legal risk is theirs. What it costs is documented rather than
enforced.

_Source:_ #230 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-notice-period-fits-its-cycle.test.js`
    - a year of notice on a yearly contract
        - is served by one step, because a year of period covers it

<!-- END proof -->

### SC-CANC-009 — A missed notice deadline moves the cancellation to the end of the next period

🟢 💰 A hard cut, not a grace period. It costs a customer real money, which is why the period a
cancellation lands in has to be stated before they confirm it.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-billing-day-survives-a-short-month.test.js`
    - a cancellation that arrives after the notice window
        - buys the period the customer is billed for, to its day
        - and without a stored anchor keeps the old, shorter answer
        - while an on-time cancellation does not reach the step at all
- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - with a notice period configured
        - before the window closes, nothing changes
        - on the last day to cancel, to its last moment, still in time
        - from the first moment of the next day, a whole period later
        - a monthly term moves by a month, not by a year
    - too late for a term that ends beside a scheduled change
        - what
- `packages/nest/tests/a-cancellation-writes-what-it-decided.test.js`
    - a declaration made after the notice window closed
        - extends the stored commitment to the period it bought
        - so a plan change cannot be scheduled inside that period
- `packages/nest/tests/a-notice-period-fits-its-cycle.test.js`
    - a notice shorter than the period behaves as it always did
        - declared in time, it ends with the period
        - declared too late, it ends one period on — which already serves it
        - the deadline is a real date, reachable by declaring earlier
        - no notice at all ends with the period, whenever it is declared
        - a term already over ends now, not at a date in the past
- `packages/nest/tests/a-window-yet-to-open-is-counted-in-the-installations-zone.test.js`
    - a cancellation in Berlin declared after its notice window closed
        - after a change of rhythm scheduled for its term end, at a month end in Berlin
        - and the account says so, in an installation in Berlin
        - with no change scheduled, a year on in the row’s own calendar
        - in a trial, at its end, whatever the notice
- `packages/nest/tests/the-last-day-to-cancel-counts-in-full.test.js`
    - the last day to cancel is in time at any hour
        - a term ending at 14:00: the whole of 2 October, and not 3 October
        - a term ending at midnight across the autumn change: the whole of 1 October, and not 2
          October
        - a term ending at midnight across the spring change: the whole of 1 March, and not 2 March
        - a day of notice: the day before the term’s last day
        - a yearly term into the year before, and a year later when missed
        - a minimum term past the period: the days count back from the commitment
        - no notice: in time until the term ends, with no deadline

<!-- END proof -->

### SC-CANC-010 — A cancellation lands on the first period end that actually serves the notice

🟢 💰 However long the notice is. Advancing by exactly one period gave a customer between 31 and 60
days of a 60-day notice depending on which day they happened to declare — the operator promised
sixty and the customer received thirty-one. A misconfiguration should cost the customer a longer
wait, not cost the operator a promise the software cannot keep.

_Source:_ #230

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - with a notice period configured
        - before the window closes, nothing changes
        - on the last day to cancel, to its last moment, still in time
        - from the first moment of the next day, a whole period later
        - a monthly term moves by a month, not by a year
    - too late for a term that ends beside a scheduled change
        - what
- `packages/nest/tests/a-notice-period-fits-its-cycle.test.js`
    - a notice longer than the period is served, not approximated
        - declaring on ${declaredOn} still buys 60 days
        - and it lands on a billing boundary, not sixty days from today
        - the anchor survives the extra steps
    - a port that does not store the billing day
        - the fallback day is read once, not at every step
        - and a single step is unaffected, which is why this hid so long
        - a stored anchor still wins over the fallback
- `packages/nest/tests/the-last-day-to-cancel-counts-in-full.test.js`
    - a missed day asks the same question of the next end
        - each end is served exactly when its own last day has not passed
        - after a change of rhythm scheduled for the term end, in the window it opens

<!-- END proof -->

### SC-CANC-035 — The last day to cancel counts in full

🟢 💰 A notice period is counted in calendar days in the installation's time zone: the last day to
cancel is the term's last day — the day before the term end where the term ends at midnight there,
the day of the term end otherwise — less the days of notice, and a cancellation declared on that
day is in time at any hour. Declared later, it lands at the first later period end whose own last
day to cancel it still meets. The day a tenant is shown as the deadline is the day the decision
applies. A term ending at 14:00 on 1 November in Berlin with thirty days of notice can be
cancelled through 2 October, at five to midnight as well; one ending at midnight before
1 November can be cancelled through 1 October, though the clocks went back in between.

_Source:_ #543

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/the-last-day-to-cancel-counts-in-full.test.js`
    - the last day to cancel
        - ${what}
    - the moment the notice window closes
        - ${what}
- `packages/nest/tests/a-cancellation-before-a-late-renewal-lands-as-after-one-on-time.test.js`
    - a subscription cancelled on the last day of a period no renewal has followed
        - ${what}, ${after}: ${ends.toISOString().slice(0, 10)}, ${plan}
        - after a downgrade asked for that same afternoon: the period that ended, and the change is
          never made
        - ${what} since the period ended: ${ends.toISOString()}, ${JSON.stringify(charged)}
- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - with a notice period configured
        - on the last day to cancel, to its last moment, still in time
        - from the first moment of the next day, a whole period later
- `packages/nest/tests/the-last-day-to-cancel-counts-in-full.test.js`
    - the last day to cancel is in time at any hour
        - a term ending at 14:00: the whole of 2 October, and not 3 October
        - a term ending at midnight across the autumn change: the whole of 1 October, and not 2
          October
        - a term ending at midnight across the spring change: the whole of 1 March, and not 2 March
        - a day of notice: the day before the term’s last day
        - a yearly term into the year before, and a year later when missed
        - a minimum term past the period: the days count back from the commitment
        - no notice: in time until the term ends, with no deadline
    - a missed day asks the same question of the next end
        - each end is served exactly when its own last day has not passed
        - after a change of rhythm scheduled for the term end, in the window it opens
    - without notice, the last day of a term no renewal has followed yet
        - ${what}: ${expected.slice(0, 10)}
    - the last day of a term a scheduled change was to follow
        - is in time until midnight, and lands where the term ended; the next day the month that
          runs counts
        - is not the last day to cancel where notice is owed
        - is the term’s own for a change scheduled before its end or past it, and counts in no trial
    - the days are the installation’s
        - a window billed in UTC is told its last day in Berlin, and stepped in its own calendar
        - an installation that names no zone counts in UTC
        - a page is named the last day in the zone the file names, UTC where it names none
    - the day a page names is the day the decision applies
        - ${what}, ${days} days of notice

<!-- END proof -->

### SC-CANC-011 — A late cancellation extends the recorded commitment to the period it bought

🟢 💰 Every other reader of the term end looks at the commitment, so a downgrade scheduled meanwhile
would otherwise land inside the period the customer had just paid for.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-writes-what-it-decided.test.js`
    - a cancellation inside a running term
        - leaves the subscription running
        - and does not touch the commitment
    - a declaration made after the notice window closed
        - extends the stored commitment to the period it bought
        - so a plan change cannot be scheduled inside that period

<!-- END proof -->

### SC-CANC-012 — Declaring the same cancellation twice does not move it

🟢 The second press reports the existing cancellation and writes nothing. Where a notice period is
configured, re-deciding after the deadline pushed an on-time declaration a whole period further
out: the customer pressed the same button twice and bought a year.

_Source:_ #212 · release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-is-declared-once.test.js`
    - cancelling twice does not move the date
        - the second request writes nothing and returns the first answer
        - a first cancellation still writes
- `packages/nest/tests/a-contract-ends-when-the-subscription-does.test.js`
    - a cancellation that was already recorded
        - is repaired on the next attempt rather than reported and left

<!-- END proof -->

### SC-CANC-013 — Two cancellations arriving at once produce one

🟢 The second one reads back what the first wrote rather than replacing an on-time date with one a
period later.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-cancellation-lands-in-the-period-it-finds.integration.test.js`
    - a cancellation lands by what it finds when it is written, against PostgreSQL
        - two cancellations at once: the second waits, and answers what the first recorded
- `packages/adapter-prisma/tests/integration/a-cancellation-lands-in-the-period-it-finds.integration.test.js`
    - a cancellation lands by what it finds when it is written, against PostgreSQL
        - two cancellations at once: the second waits, and answers what the first recorded
- `packages/nest/tests/a-cancellation-is-a-boundary.test.js`
    - two declarations arriving at once
        - the second one reports the first one rather than replacing it
- `packages/nest/tests/a-cancellation-lands-in-the-period-it-finds.test.js`
    - a cancellation lands by what it finds when it is written
        - two cancellations at once: the second waits, and answers what the first recorded

<!-- END proof -->

### SC-CANC-014 — A repeated cancellation does not explain itself with figures it cannot know

🟢 The deadline and whether the declaration was late come back as unanswered rather than recomputed,
because recomputing them would report a declaration that landed a period late as an on-time one.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-is-declared-once.test.js`
    - what a repeat may say about the first cancellation
        - the date, and nothing it cannot know
        - while a first cancellation explains itself in full
    - a cancellation older than the fields that describe it
        - stops the renewal
        - and a repeat of it is recognised as one
- `packages/nest/tests/a-cancellation-writes-what-it-decided.test.js`
    - a cancellation older than the fields that describe it
        - still reports when it lands
        - and an uncancelled subscription still reports nothing

<!-- END proof -->

### SC-CANC-015 — A tenant who has cancelled is told from which date

🟢 And the act they have already performed is no longer offered to them. A tenant who cancels in
month three of a year and sees only the word "cancelled" has lost nothing yet and believes they
have.

_Source:_ #219

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-writes-what-it-decided.test.js`
    - confirming a cancellation that lands immediately
        - is not refused for having read the clock a moment earlier
        - but a date still in the future is refused
- `packages/ui-vue-tenant/tests/component/an-ended-subscription-reads-as-ended.test.ts`
    - a subscription that has ended
        - says so, in the past tense
        - and offers neither of the two acts it no longer has
    - a cancellation still to come
        - runs unchanged, and says that instead
        - and the plan can still be changed
    - a subscription with no cancellation
        - says nothing about one and offers both acts
    - a cancellation older than the fields that describe it
        - is read from the only column it has
    - a card left open across the moment
        - follows the boundary instead of the last render
        - reaches a boundary further away than one hop
        - and asks for no delay the platform would truncate
    - the page around the card
        - shows an ended subscription as ended, whatever its status column says
        - does not call one ended that is cancelled and still runs
        - nor one the server calls cancelled without saying when it ends
        - and a running one keeps its badge and its billing date
    - a cancellation that arrives after the page did
        - is measured from now, not from when the card was created

<!-- END proof -->

### SC-CANC-016 — A subscription is in one of three states, not two

🟢 Running; running with a cancellation still to come; over. The middle one is the one that gets
lost, and it keeps every entitlement it had until the date arrives. A page showing it follows the
effective moment on a timer rather than on the last render.

_Source:_ #219 · release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/every-way-a-tenant-meets-the-end.test.js`
    - what else ends when the subscription does
        - the frozen contract is ended on the same date
        - and a cancellation already recorded repairs its contract too
        - and a consumer without contracts is unaffected
- `packages/ui-vue-tenant/tests/component/a-cancelled-plan-still-runs.test.ts`
    - while nothing is cancelled
        - the tenant is offered the act
        - and told nothing about a cancellation
    - once it is cancelled
        - the date is shown, not just the word
        - and the subscription is described as unchanged until then
        - the act is no longer offered
        - changing plan still is
- `packages/ui-vue-tenant/tests/component/an-ended-subscription-reads-as-ended.test.ts`
    - a subscription that has ended
        - says so, in the past tense
        - and offers neither of the two acts it no longer has
    - a cancellation still to come
        - runs unchanged, and says that instead
        - and the plan can still be changed
    - a subscription with no cancellation
        - says nothing about one and offers both acts
    - a cancellation older than the fields that describe it
        - is read from the only column it has
    - a card left open across the moment
        - follows the boundary instead of the last render
        - reaches a boundary further away than one hop
        - and asks for no delay the platform would truncate
    - the page around the card
        - shows an ended subscription as ended, whatever its status column says
        - does not call one ended that is cancelled and still runs
        - nor one the server calls cancelled without saying when it ends
        - and a running one keeps its badge and its billing date
    - a cancellation that arrives after the page did
        - is measured from now, not from when the card was created

<!-- END proof -->

### SC-CANC-017 — The period a cancellation lands in is stated before the tenant confirms it

🟢 Not afterwards, and not on a receipt.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-writes-what-it-decided.test.js`
    - confirming a cancellation that lands immediately
        - is not refused for having read the clock a moment earlier
        - but a date still in the future is refused

<!-- END proof -->

### SC-CANC-018 — The agreed contract ends when the subscription does, not when the customer declares

🟢 Both mistakes are available and both are wrong. Leaving it in force forever outlives the
agreement; ending it on declaration removes it from every lookup while the customer is still under
contract and still paying, so the invoicing side stops finding it.

_Source:_ #218 · release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-contract-ends-with-its-subscription.integration.test.js`
    - a contract ends where its subscription does, whichever end is written last, against PostgreSQL
        - a cancellation ends its contract on the day it lands, and not before
        - an end at once while the cancellation ends the contract waits for the lock, and the
          contract follows it
        - the cancellation while an end at once ends the contract waits for the lock, and leaves the
          contract there
        - an end an operator moved later through terminate stands when the cancellation ends the
          contract after it
        - the contract is read and ended on the transaction that holds the lock, and beside it
          nowhere
- `packages/adapter-prisma/tests/integration/a-contract-ends-with-its-subscription.integration.test.js`
    - a contract ends where its subscription does, whichever end is written last, against PostgreSQL
        - a cancellation ends its contract on the day it lands, and not before
        - an end at once while the cancellation ends the contract waits for the lock, and the
          contract follows it
        - the cancellation while an end at once ends the contract waits for the lock, and leaves the
          contract there
        - an end an operator moved later through terminate stands when the cancellation ends the
          contract after it
        - the contract is read and ended on the transaction that holds the lock, and beside it
          nowhere
- `packages/nest/tests/a-contract-ends-when-the-subscription-does.test.js`
    - a cancellation that lands at the end of the term
        - leaves the contract findable until that date
        - and not one moment past it
    - a cancellation that lands at once
        - ends the contract now, status and all
    - a contract ended after the end of its subscription
        - ${what}: in force until the end and not after, and not closed
        - declared at that very moment: closed
    - the end a contract is given
        - is read from the subscription under the lock, and the contract read and ended on its
          transaction
        - is none where the subscription records no end any more, and the contract runs on
- `packages/nest/tests/a-contract-ends-with-its-subscription.test.js`
    - a contract ends where its subscription does, whichever end is written last
        - a cancellation ends its contract on the day it lands, and not before
        - an end at once while the cancellation ends the contract waits for it, and the contract
          follows the end at once
        - the cancellation while an end at once ends the contract waits for it, and leaves the
          contract where the end at once put it
        - an end an operator moved later through terminate stands when the cancellation ends the
          contract after it
        - the contract is read and ended on the transaction that holds the lock, and beside it
          nowhere
- `packages/nest/tests/every-way-a-tenant-meets-the-end.test.js`
    - what else ends when the subscription does
        - the frozen contract is ended on the same date
        - and a cancellation already recorded repairs its contract too
        - and a consumer without contracts is unaffected

<!-- END proof -->

### SC-CANC-019 — Recording a cancellation is never blocked by something that follows it

🟢 If the contract could not be closed or the record of the act could not be written, the
cancellation still stands. A tenant is not left uncancelled because a secondary step failed.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-writes-what-it-decided.test.js`
    - a cancellation inside a running term
        - leaves the subscription running
        - and does not touch the commitment
- `packages/nest/tests/a-contract-ends-when-the-subscription-does.test.js`
    - a tenant with no contract at all
        - is not an error
- `packages/nest/tests/an-end-leaves-the-contract-of-the-activation-to-be-written.test.js`
    - the account after the end
        - the end stands, and the account then writes the contract to it and charges the days
- `packages/nest/tests/the-run-ends-a-contract-left-open.test.js`
    - a contract left open when its subscription ended
        - ${way.way}: the next run ends it there and records the end, and the months cost what they
          do
        - ${way.way}, and the run fails to end it: no end is recorded, and the run after ends it
          once
        - ended at once and credited once, however often the run comes
        - a cancellation that has not landed: the run leaves its contract open until it has
        - a contract that ended with its subscription is left as it ended

<!-- END proof -->

### SC-CANC-046 — A contract left open when its subscription ended is ended by the next run

🟢 A subscription ends and the store fails to end its contract. The end stands (`SC-CANC-019`), and
an open contract grants and charges nothing after it; but it would keep the tenant from coming back
(`SC-CANC-036`) and their data from being deleted, for good. So the run that records the
subscriptions that ended, every quarter of an hour, ends such a contract on the day the subscription
ended before it records that end — whether the tenant cancelled, ended at once, or a trial ran out.
What was due by then is charged first. Where the contract cannot be ended, that end is not recorded
yet and the next run tries again; the ends of other tenants are recorded all the same.

Where it stops: an installation that records no ends has no such run, and there a cancellation
declared again ends the contract. A contract that begins after the end and replaced none is left as
it is (`SC-CANC-047`). An end recorded already is not looked at again.

_Source:_ #338, #339 (decided 2026-12-29)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a subscription ended at once under a withdrawal, against PostgreSQL
        - the run that records it ends a contract left open › its contract the database refuses to
          end: the end stands, and the run that can end it records it
        - the run that records it ends a contract left open › the tenant comes back while the run
          records it: the run waits, and the contract of the return stays in force
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a subscription ended at once under a withdrawal, against PostgreSQL
        - the run that records it ends a contract left open › its contract the database refuses to
          end: the end stands, and the run that can end it records it
        - the run that records it ends a contract left open › the tenant comes back while the run
          records it: the run waits, and the contract of the return stays in force
- `packages/nest/tests/a-trial-that-ran-out-is-ended-by-the-application.test.js`
    - a trial that ran out, ended by the application
        - whose contract cannot be ended: the trial ends, no end is recorded yet, and called again
          it ends both
- `packages/nest/tests/an-ended-subscription-is-recorded-once.test.js`
    - the contract of a subscription that ended ends before its end is recorded
        - one that cannot be ended keeps no other tenant’s end from being recorded, and the next run
          records it
        - its account is brought up to date first, and one that fails keeps nothing from ending
        - an end its tenant came back from ends no contract
- `packages/nest/tests/the-run-ends-a-contract-left-open.test.js`
    - a contract left open when its subscription ended
        - ${way.way}: the next run ends it there and records the end, and the months cost what they
          do
        - ${way.way}, and the run fails to end it: no end is recorded, and the run after ends it
          once
        - ended at once and credited once, however often the run comes
        - a cancellation that has not landed: the run leaves its contract open until it has
        - a contract that ended with its subscription is left as it ended
    - a contract that begins after the end: December is charged at its price before it is ended

<!-- END proof -->

### SC-CANC-020 — An ended subscription leaves the tenant a period to read and export before its deletion

🔵 _(Superseded on 2026-11-10 by `SC-CANC-027`.)_ 🔒 A subscription that ends while still a trial,
with no contract ever frozen (`SC-SPEC-005`), ends the same way. The period is named in
`config/saas.yaml`. Every subscription that ends has one deletion date, recorded and told to the
tenant. A cancellation the tenant confirmed carries the date announced at confirmation
(`SC-CANC-021`); a subscription that ends without one, by a trial running out or by an operator
ending it on the spot (`SC-CANC-003`), gets its date computed from the period at the moment it ends.
A later change to the period moves neither, and the one way to delete earlier is `SC-ADM-020`'s. A
new subscription for the tenant before that date lifts it, and that subscription ending records a
date of its own. What a tenant may do during the period is `SC-ADM-052`'s to enforce, and how the
deletion runs is `SC-PRIV-022`'s.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-CANC-021 — The read-only period and the deletion date are stated before a tenant cancels

🟢 🔒 Beside the period the cancellation lands in, which
`SC-CANC-017` states. The deletion date stated when the tenant confirms is recorded with the
cancellation, and a later change to the period in `config/saas.yaml` applies to cancellations
confirmed after it, never moving a date already announced. The one way a tenant is deleted before
that date is an early deletion the operator confirms for a legal reason (`SC-ADM-020`).

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-cancellation-announces-its-deletion-day.test.js`
    - the days a confirmed cancellation announces
        - landing at midnight in the zone, its first day without the subscription is the next one
        - landing a millisecond before midnight in the zone, the day it lands on is the earlier one
        - in a zone behind UTC, the day is the one the zone shows
        - the same moment read in UTC lands a day later
        - a period across the change back from summer time counts days, not 24-hour spans
        - one read-only day leaves the day it lands on as the last readable day
        - confirmed on the day it lands, hours before it lands, counts from that day
        - confirmed after it lands, on the same day, still counts from that day
        - confirmed days after it lands counts from the day it is confirmed
        - confirmed a minute into the next day counts from the next day
        - never leaves less than the period from the day it is confirmed, nor from the day it lands
    - an announcement read back from a store
        - takes its day from Prisma's date at midnight UTC and from Drizzle's text alike, and keeps
          its period
        - reads back as what the tenant was told: its period, its deletion day and the day before it
- `packages/nest/tests/a-cancellation-announces-the-day-its-data-is-deleted.test.js`
    - what the account says cancelling now would tell the tenant
        - for a cancellation landing at the term end: the days counted from that end, in the
          installation’s zone
        - for one landing at once: the days counted from the moment it would land
        - and says nothing was told while nothing was confirmed
    - confirming a cancellation
        - records exactly the days the account stated, and the answer, the audit entry and the
          account afterwards repeat them
        - landing at once records the days counted from the moment it landed
    - confirming a cancellation again
        - where a day was told, changes nothing and answers that day, though the page sent › the day
          on record
        - where a day was told, changes nothing and answers that day, though the page sent › the day
          counted now
    - a pilot that cancels
        - is told the day as every tenant is: by the account, the answer and the record
- `packages/nest/tests/a-trial-that-ran-out-is-ended-by-the-application.test.js`
    - a trial that ran out, ended by the application
        - a trial its tenant cancelled, and was told a day for, ends with that day
- `packages/nest/tests/an-ended-subscription-is-recorded-once.test.js`
    - the end of a subscription its tenant was told a day for
        - is recorded with that day though the period since was › shortened
        - is recorded with that day though the period since was › lengthened
        - beside one told no day, which is counted with the period in force
        - recorded a day late, keeps the day it was told, and holds its tenant from when it ended
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the routes a tenant ends its subscription through
        - are handed the service that records the ends, where serving tenants composes it
        - wired by hand with them, the account tells the day
- `packages/ui-vue-tenant/tests/component/the-deletion-day-confirmed-is-the-one-shown.test.ts`
    - the confirmation of a cancellation
        - says until when the data can only be read and the day it is deleted, as the server named
          them
        - says it after a notice deadline as well
        - and while a retirement of the version is pending
        - sends the deletion day it showed beside the date
        - where the server works out another day, shows the new one, and the next confirmation sends
          it
        - where the server answers no deletion, says nothing of deletion and sends no day
        - where the server predates the days, says nothing of deletion and sends no day
    - in either language
        - in German: the cancellation and the end at once fill in both days
        - in English: the cancellation and the end at once fill in both days

<!-- END proof -->

### SC-CANC-022 — A tenant is reminded before its data is deleted

🔵 _(Superseded on 2026-12-14 by `SC-CANC-038`.)_ 🔒 By email to the tenant's administrators, who can
take the export (`SC-PRIV-024`), at each lead time `config/saas.yaml` names in days before the
deletion date (`SC-CANC-027`). Lead times that have already passed when the subscription ends are
covered by one reminder sent at once rather than skipped, so a period shorter than a lead time still
gives notice, and a run that repeats sends no reminder twice. Each reminder sent is part of the
deletion record (`SC-PRIV-024`).

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-CANC-038 — A tenant is reminded before its data is deleted

🟢 🔒 By email to the tenant's administrators, who can take the export
(`SC-PRIV-024`), at each lead time `config/saas.yaml` names in days before the deletion date
(`SC-CANC-027`). Lead times that have already passed when the subscription ends are covered by one
reminder sent at once rather than skipped, so a period shorter than a lead time still gives notice,
and a run that repeats sends no reminder twice. Each reminder sent is part of the deletion record
(`SC-PRIV-024`). No reminder goes while the deletion is held by a contract running past the end
(`SC-PRIV-026`), by a pilot or by a suspension (`SC-PRIV-030`). Where the hold is lifted before the
day, the next run sends the reminder due, as for a lead time that passed; after the day, none.

_Source:_ #276 · #339 (decided 2026-11-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-tenant-is-reminded-before-its-deletion.test.js`
    - the reminder due before a deletion
        - is none the day before the largest lead time is due
        - is the largest lead time on its day
        - is none the day after, once that reminder was told
        - is none the day before the next lead time is due
        - is the next lead time on its day
        - is the smallest lead time on its day, once the others were told
        - is still the smallest lead time the day before the deletion, where no run told it
        - is none on the deletion day itself, though nothing was told
        - is none after the deletion day
        - covers two lead times that passed between runs with one reminder, for the smaller
        - covers the lead times a period shorter than them passed with one reminder at once
        - covers every lead time with one reminder where the period is shorter than all of them
        - is the same whatever order the file names the lead times in
        - counts a lead day back across the end of a year
        - counts a reminder told for a lead time the file no longer names as covering the larger
          ones
        - is a lead time added to the file after a larger one was told, on its day
        - takes a lead time longer than the calendar reaches back as one due long since
    - the day a reminder is decided on
        - is the installation's day ahead of UTC, not UTC's
        - is the installation's day behind UTC, not UTC's
- `packages/nest/tests/a-tenant-is-reminded-before-its-deletion.test.js`
    - the reminders before a deletion
        - on the largest lead time's day, one reminder names the end, both days and the lead time,
          and is recorded with whom it reached and how
        - none the day before, by a quarter of an hour
        - a run that repeats, the same day or the next, sends nothing twice
        - each later lead time goes on its own day, and none after the deletion day has come
        - ten days to go when the end is recorded: the 29- and 10-day lead times are covered by one
          reminder at once, and the 3-day one goes on its day
        - an end whose deletion day has come, or passed, is reminded of nothing
        - reads every tenant's ends and reminders in one go, across tenants through the bypass
        - two instances racing over one end send its reminder once
        - a port that throws lets the reminder go, and the next run sends it
        - a port that tells nobody is recorded as told to nobody and not tried again; the next lead
          time still goes on its day
        - a reminder that cannot be put together fails for its end alone, and the next run sends it
    - an end the deletion no longer waits for
        - a tenant whose deletion is under way is reminded of nothing, and its report of what to
          keep is not asked
        - an end whose reason was lifted is reminded of nothing: its tenant is not deleted on that
          day
        - a reason held for another of the tenant's subscriptions does not hold this end
        - of two ends holding one tenant, only the one that ended last is reminded of, with its day
        - a tenant whose contract runs past the end that decides it is reminded of nothing; one
          without such a contract is
        - without the reasons kept, no end holds its tenant, none is deleted, and none is reminded
    - a deletion the platform holds
        - ${what}: none on its lead time's day, nothing on record, and the next run after it sends
          the one due
        - ${what} past a lead time, gone after the next: only the one due then is sent
        - for a change of plan that is due and not made is reminded all the same: a run makes the
          change, and the day comes
        - of one tenant alone holds up no reminder of another, the pilots read in one go
        - for one tenant the application cannot answer for, reminds the others, and the log says so
          without its message
    - a reminder another run still holds
        - holds back the smaller lead time, so no second e-mail goes out alongside it
        - once delivered, covers what it covers, and the smaller lead time goes by the next run
        - once let go, covers nothing: the smaller lead time goes, and the larger one never
        - a claim older than a quarter of an hour holds back nothing
        - taken on by an instance whose clock runs behind the one that recorded the end, still holds
          it back
        - holds back only its own end's reminders
    - two instances deciding on different lead times at once
        - never send two reminders, whatever the order of the two claims and the two checks
        - where each sees the other, both let go and nothing goes; the next run sends exactly one
        - a fresh read that fails lets the claim go as a failure, and the next run sends the
          reminder
    - a reminder of a larger lead time left undelivered
        - is never sent once a smaller one is due, through every run until the deletion day
    - the lead times a reminder is decided by
        - are the file's the application started with: changed and restarted after the end was
          recorded, the new ones apply to it and nothing is told twice
        - count the installation's day ahead of UTC, not UTC's
        - count the installation's day behind UTC, not UTC's
    - the quarter-hourly run
        - records the ends first, reminds after, and sets off the deletions last
        - a run whose recording fails still reminds the ends recorded before
        - a run whose reminding fails lets the next one try again
        - under a maintenance lock neither records nor reminds; the next run catches up
        - a run still going when the next is due lets it pass, and nothing is asked twice
    - the reminders, as the platform wires them
        - an end the run records is reminded by the same run where a lead time is already due, with
          what its tenant keeps, through the port and into the record named
        - the run that records the ends reminds after them; without it, the reminders are there for
          the application to call
        - a tenant the operator suspended, and a pilot, are reminded of nothing, and one beside them
          is
        - is left alone by the version notice run, which sweeps every other kind's notices left
          undelivered
    - a reminder left undelivered, in the record the invoice collections tell from
        - is not told by the collection run, which tells its own notices left undelivered
- `packages/nest/tests/plan-catalog-loader.test.js`
    - lead times nobody named are refused, and the field is named
    - a list of lead times that promises no reminder, or one twice, is refused
    - lead times in any order, the period shorter than some, are read as written
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the lead times of a catalogue built in code
        - left out, the start is refused, naming the field
        - given as ${JSON.stringify(given)}, the start is refused, naming the field
        - given as [1], the smallest the schema takes, the application starts
- `packages/nest/tests/the-notices-are-wired-where-tenants-are-served.test.js`
    - the notice port, which serving tenants cannot start without
        - left out, the start is refused with one sentence naming the option, the port and why
        - passed to the version notices instead, the start is refused for both: the port missing,
          and given where it is not read
        - given, nothing is refused
        - without tenant billing, it is not asked for
        - tenant billing wired by hand with the ends and without it does not start, naming the
          option and the port
        - tenant billing wired by hand with the version notices and without it does not start
    - the port and the record, named once
        - reach every service that sends or records a notice
        - where no record is named, the bundle's is the one every service records in
    - a notice option given where it is no longer read
        - \
        - \
        - all three at once refuse the start with a sentence each
        - set to undefined, as a spread may leave it, names nothing and is not refused
- `packages/nest/tests/where-a-deletion-stands-is-read-naming-no-person.test.js`
    - a deletion done, on the record of its subscriber
        - is read once the application has no tenant any more, with every store, the commercial
          record, the reminders and the downloads, naming no person
        - of a tenant that came back once, keeps the reminders and downloads of the end it was
          deleted for
        - names no person while the deletion is under way and the rows still name them
        - counts a reminder that reached nobody as 0, and one not delivered as not delivered
        - says on both pages that a suspension kept the export from being taken between the end and
          the deletion
- `packages/ui-vue/tests/component/subscriber-record-shows-its-deletions.test.ts`
    - the subscriber's record shows its tenants' deletions
        - a tenant the application no longer has, named by its id, with all that is recorded of its
          deletion
        - a deletion just begun says what is not there yet
        - a deletion halted for a lost commercial record marks the part that fell
        - a deletion still to come shows where it stands, and no record yet
        - two tenants, each with its own deletion, in the order the server gives them
        - a subscriber with no deletion says so
        - a read that fails says so, and asks again on retry
        - a subscriber the platform does not have shows nothing to delete
        - without the capability, nothing is asked and no section is shown

<!-- END proof -->

### SC-CANC-029 — A tenant that ends its subscription at once is told the deletion day first

🟢 🔒 Ending at once while a feature is withdrawn (`SC-CANC-024`) is the other way a tenant ends its
own subscription, and it follows `SC-CANC-021`: before confirming, the tenant reads the last day it
can still read on and the day its data is deleted, and the confirmation records that day. A
subscription that was cancelled for a later date and told a day then is shown that day again, and
keeps it. A booking that ends alone deletes nothing, and states no day. The message that tells the
subscriber of the end names both days.

_Source:_ #276 · #337 (decided 2026-11-10)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - the day its data is deleted on, where a subscription ends at once
        - is stated by the preview and the end, recorded by the end, and named in its notice
        - is none for a booking that ends alone, and none is recorded
        - is the day the tenant was told when it cancelled for a later date: shown, kept and named
        - through the route, is checked against the day sent, recorded as told by the administrator,
          and audited
- `packages/nest/tests/an-operator-withdraws-a-feature.test.js`
    - an end at once, sent by the run
        - hands the application the deletion day a notice names, and one recorded before notices
          named it as it was recorded
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the routes a tenant ends its subscription through
        - are handed the service that records the ends, where serving tenants composes it
- `packages/ui-vue-tenant/tests/component/the-deletion-day-confirmed-is-the-one-shown.test.ts`
    - ending at once
        - the subscription: says until when the data can only be read and the day it is deleted, and
          sends that day
        - one booking: says nothing of deletion, and sends no day
        - where the installation names no deletion day, says nothing of deletion and sends none
        - where the server works out another day, reads it again, shows the new one, and the next
          confirmation sends it
        - the subscription: says what happens to the data last, after what is credited for the time
          after the end
        - a user who may not end reads the same days
    - in either language
        - in German: the cancellation and the end at once fill in both days
        - in English: the cancellation and the end at once fill in both days

<!-- END proof -->

### SC-CANC-030 — A subscription that ends earlier than announced keeps the day its tenant was told

🟢 🔒 A cancellation confirmed for the end of a term can still end sooner: its tenant ends it at
once (`SC-CANC-024`), or the operator ends it through the application's own path (`SC-CANC-003`).
The end is recorded with the day announced at confirmation all the same (`SC-CANC-021`), so the
tenant reads for longer rather than losing its data sooner than it was told. Only an end that lands
later than the one announced is given a day counted from the period (`SC-CANC-027`), as a
subscription told none is: the announcement was made for an end that did not happen, and its day
could come before the end itself.

_Source:_ #276 · #337 (decided 2026-11-10)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-cancellation-announces-its-deletion-day.test.js`
    - the end an announced day is kept for
        - landing at the very moment announced keeps it
        - landing a millisecond later does not
        - landing a millisecond earlier keeps it
        - landing months earlier, ended at once, keeps it
- `packages/nest/tests/an-ended-subscription-is-recorded-once.test.js`
    - the end of a subscription its tenant was told a day for
        - ended earlier than it was told, at once, is recorded with the day it was told
        - keeps that day only for an end that landed no later than announced, and holds its tenant
          whichever day it gets

<!-- END proof -->

### SC-CANC-031 — The deletion day a tenant confirmed is the one it was shown

🟢 🔒 The confirmation of a cancellation, and of an end at once, carries the deletion day its dialog
stated. Where SaaSiCat works out another day — the read-only period changed in between, or midnight
passed on an end that lands at once — it refuses with `CANCELLATION_TERMS_CHANGED` before anything
is written and answers the day that would apply now, so the dialog asks again with it. A caller that
sends no day is not checked, and its answer names the day recorded.

_Source:_ #276 · #337 (decided 2026-11-10)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-announces-the-day-its-data-is-deleted.test.js`
    - what the account says confirming a cancellation already declared would leave on record
        - told no day: the day counted from the date it lands on, which a repeat sent back with it
          records
        - told no day: a repeat sent the day counted from where cancelling now would land is
          refused, with the day counted from its date
        - told a day: that day, as announcedDeletion names it
        - landed: none, since nothing is told afterwards
    - confirming a cancellation
        - records exactly the days the account stated, and the answer, the audit entry and the
          account afterwards repeat them
        - is refused, with the days that apply now and nothing written, where the page showed › a
          day earlier
        - is refused, with the days that apply now and nothing written, where the page showed › a
          day later
        - is taken, and records the days the server counts, from a page that › sends no day
        - is taken, and records the days the server counts, from a page that › sends the day as null
    - where no deletion day can be recorded
        - a page that showed a day there is asked again, and nothing is written
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - the day its data is deleted on, where a subscription ends at once
        - is asked again, before anything is written, where the page showed › a day earlier
        - is asked again, before anything is written, where the page showed › a day later
        - is asked again where the page showed a day and none is recorded here
        - through the route, is checked against the day sent, recorded as told by the administrator,
          and audited
- `packages/ui-vue/tests/the-deletion-day-shown-is-sent.test.js`
    - a cancellation sends what the page showed
        - the date and the deletion day, where both were shown
        - the date alone, where no deletion day was shown
        - nothing, where nothing was shown
    - ending at once sends the deletion day the preview showed
        - where it showed one
- `packages/ui-vue-tenant/tests/component/the-deletion-day-confirmed-is-the-one-shown.test.ts`
    - the confirmation of a cancellation
        - sends the deletion day it showed beside the date
        - where the server works out another day, shows the new one, and the next confirmation sends
          it
    - ending at once
        - the subscription: says until when the data can only be read and the day it is deleted, and
          sends that day
        - where the server works out another day, reads it again, shows the new one, and the next
          confirmation sends it

<!-- END proof -->

### SC-CANC-032 — A cancellation stands where its deletion day was not recorded; a repeat records it

🟢 🔒 The cancellation is written first and decides which of two requests declared it. The one that
lost records no day (`SC-CANC-013`), and the day is recorded once: by the request that won, or by a
repeat that finds none recorded. Where recording the day fails, the cancellation stands
(`SC-CANC-019`) and the request answers the failure. Declaring it again changes no date
(`SC-CANC-012`) and records the day for a cancellation that has none and has not landed yet — one
whose day failed to be recorded, one declared before SaaSiCat announced days, or one declared
through the application's own path — under the same check of what the page showed (`SC-CANC-031`). A
cancellation that has landed is announced no day afterwards: its end is recorded with a day counted
then (`SC-CANC-027`). An end at once has no repeat (`SC-CANC-029`): where its day cannot be
recorded, the end stands and is audited without a day, its answer names none, and it is given its
day when its end is recorded.

_Source:_ #276 · #337 (decided 2026-11-10)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-announces-the-day-its-data-is-deleted.test.js`
    - confirming a cancellation again
        - where a day was told, changes nothing and answers that day, though the page sent › the day
          on record
        - where a day was told, changes nothing and answers that day, though the page sent › the day
          counted now
        - where none was told and it has not landed, tells it now, records it and audits the day as
          its own entry
        - where another repeat records the day first, answers that day and leaves the audit to it
        - where none was told, refuses a page that showed another day before it writes anything
        - once it has landed, tells nothing, records nothing and audits nothing
    - a confirmation whose days cannot be recorded
        - leaves the cancellation standing, audits it without a day and answers the failure; a
          repeat records the days and audits them, once it can
    - two confirmations at the same moment
        - make one cancellation and one announcement, and it is the one the winner recorded
        - the one that lost the cancellation announces nothing, and answers what the winner recorded
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - the day its data is deleted on, where a subscription ends at once
        - that cannot be recorded leaves the end standing, still credits and tells, logs it once and
          answers that none is on record
        - through the route, where the day cannot be recorded, the end stands, answers, is audited
          without a day, credits and tells
        - that could not be recorded is given by the run: counted from the day it ended, recorded
          once, and its tenant held from that moment
        - that could not be recorded, given by a run after midnight in the zone, is a day later than
          its page showed: the gap keeps the data longer, never shorter

<!-- END proof -->

### SC-CANC-033 — An ended subscription's deletion day is shown to the tenant and to the operator

🔵 _(Superseded on 2026-12-14 by `SC-CANC-037`.)_ 🔒 Once the end of a subscription is recorded
(`SC-CANC-027`), every user of its tenant reads, beside the reason that holds the tenant back
(`SC-ADM-054`), the last day the tenant can still read on and the day its data is deleted on, in the
installation's days. The operator's page for the tenant names the deletion day beside the same
reason (`SC-ADM-053`), and every download of the tenant's export (`SC-PRIV-020`) with its day and
who took it, or that none was taken yet. Until the end is recorded, neither names a day.

_Source:_ #337 (decided 2026-11-12)

### SC-CANC-037 — An ended subscription's deletion day is shown to the tenant and to the operator

🟢 🔒 Once the end of a subscription is recorded (`SC-CANC-027`),
every user of its tenant reads, beside the reason that holds the tenant back (`SC-ADM-054`), the
last day the tenant can still read on and the day its data is deleted on, in the installation's
days. The operator's page for the tenant names the deletion day beside the same reason
(`SC-ADM-053`), and every download of the tenant's export (`SC-PRIV-020`) with its day and who took
it, or that none was taken yet. Until the end is recorded, neither names a day. While the platform
holds the tenant's deletion (`SC-PRIV-030`), its users read that it is read-only and neither day;
the operator's page still names the deletion day.

_Source:_ #337 (decided 2026-11-12) · #339 (decided 2026-11-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-ended-subscription-names-its-days-and-offers-the-export.test.js`
    - whether an ended subscription's deletion is due, by the installation's day
        - the day before the deletion day, it is not due
        - on the deletion day itself, it is due
        - and after it, while nothing has deleted the data, still due
        - where the installation is ahead of UTC, it is due on its own day, while UTC is still on
          the day before
        - where the installation is behind UTC, it is not due yet, while UTC is on the day already
        - every other reason, and an end not recorded yet, says nothing of it
    - an ended subscription names its days to every user
        - the last day the tenant can read, and the day its data is deleted on
        - the last day before a deletion on the first of a year is the last of the year before
        - every other reason names no days, even where a day is read under its reference
        - an ended subscription whose end is not recorded yet names no days
    - while the platform holds the deletion, its users are told neither day
        - a pilot: held, and no day, before its day and after it
        - a suspended tenant: held, and no day
        - a tenant held by neither, also beside an unpaid invoice: its days, and not held
        - another subscription being a pilot holds nothing
        - where whether it is a pilot ${what}: held, and no day
        - a pilot whose end is not recorded yet is held as well
        - once the deletion has begun, neither a pilot nor a suspension holds it
        - every other reason says nothing of it
- `packages/nest/tests/the-application-delivers-the-tenants-export.test.js`
    - the operator's page lists a delivered download as it lists one the platform served
        - with its moment, who took it and its size, the oldest first
- `packages/nest/tests/the-days-and-downloads-of-an-ended-subscription-are-shown.test.js`
    - every user of the tenant reads the days its ended subscription leaves
        - a user without any role reads the last readable day and the deletion day
        - a user holding the billing permission reads them too, and the administrator is offered the
          export
        - both reads say whether the deletion is due, by the moment they are asked at
        - the ends are read once, whatever the number of reasons
        - and not at all where no subscription ended
        - a tenant's own users read the ends within its own scope
    - while the platform holds the deletion
        - of ${what}: no user is told a day, on either read, and the operator still reads it
        - of none of them: the days, and that nothing holds it
        - for a change of plan that is due and not made: the days all the same, since a run makes it
          and the tenant is deleted then
        - that its subscription cannot be read is said once a day, with the code and not the message
        - the subscription is read once, and not at all where none ended
    - the operator's page names the day and every download of the export
        - the deletion day, and every download with its moment and who took it, the oldest first
        - none taken yet is an empty list, not an absent one
        - every other reason carries neither a day nor downloads
        - an ended subscription whose end is not recorded yet carries no day and no downloads
        - a tenant that came back and ended again is listed the downloads of this end alone
        - another tenant's downloads under the same subscription are not listed
        - the ends and the downloads are read once each, past the tenants’ policy
        - and not at all where no subscription ended
        - where nothing answers for the ends, the reason stays without a day
- `packages/ui-vue/tests/component/tenant-detail-shows-why-a-tenant-is-held-back.test.ts`
    - an ended subscription in the tenant detail's access section
        - names the deletion day, and every download of the export with its day and who took it, the
          oldest first
        - says that nobody has taken the export yet where no download is recorded
        - names no deletion day while the end is not recorded yet
        - names neither a deletion day nor downloads beside the reasons of other kinds
    - whoever took the export
        - "${by}" reads as "${reads}" in ${locale}
- `packages/ui-vue-tenant/tests/component/a-held-back-tenant-reads-why.test.ts`
    - the banner of a tenant whose subscription ended
        - tells a user who is not its administrator the last day it can read and the day its data is
          deleted on, and offers no export
        - tells its administrator the same two days
        - names the two days in German to a German reader
        - once the deletion day has come and nothing has deleted the data, says the deletion is due
          and that it can still read
        - says the deletion is due in German to a German reader
        - being deleted past the deletion day, names the two days as days and says nothing of
          reading now
        - names no days while the end is not recorded yet
        - while suspended, names no day and says nothing of reading now, and offers no export
        - while being deleted, names the two days as days and says nothing of reading now
        - while being deleted, names the two days as days in German to a German reader
    - the banner of a tenant whose deletion only the platform holds
        - tells a held pilot's administrator that it can read, with no day of reading or deleting,
          and offers its export and its return
        - in German, the same: no day, the export and the return offered
        - where nobody can tell whether it was a pilot, offers the export and no return, and says
          nothing in its place
        - tells a user who is not its administrator the same, and offers no export
        - held by a suspension: suspended, no day, and no export

<!-- END proof -->

### SC-CANC-023 — A plan retirement lets a subscription cancel without notice until it takes effect

🟢 💰 Neither the notice period nor a minimum term holds it: those are the terms the operator is
changing. A cancellation declared by the last day the notice names lands at the end of the period
running, and the page states that date before the customer confirms. Once the subscription has left
the retired version — a newer version taken — or the retirement has taken effect, notice and term
apply again.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-lets-a-subscriber-leave-without-notice.test.js`
    - a subscription a retirement reaches
        - is shown the retirement it was told of
        - is offered to leave at the end of the period it is in, without notice or minimum term
        - is cancelled for that date when it confirms
        - once the retirement has taken effect, owes notice and term again
- `packages/nest/tests/a-tenant-acts-while-their-change-is-due.test.js`
    - a cancellation while a change is due
        - where ${which}
- `packages/nest/tests/an-operator-announces-a-retirement.test.js`
    - the retirement that reaches a subscription
        - is what the subscriber was told, until it takes effect
        - is none once the subscription has left the retired version
        - is none while its notice has reached nobody, and the notice once it has
        - is none for a subscription told only of an offer

<!-- END proof -->

### SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once

🟢 💰 Without notice, at the moment the tenant's administrator declares it, for as long as the feature
is missing — also where the subscription is already cancelled for a later date, provided the
application's subscription store can end it early; where it cannot, the refusal says so and the
cancellation stands. Before confirming, the tenant reads what ends and what is credited
(`SC-PRIC-075`). Every add-on ends with the subscription. Nobody else in the tenant may end it, and
a subscription the withdrawal did not reach, or one that has ended, is refused with its code. Nobody
is reminded: doing nothing costs the subscriber nothing, because the reduction applies by itself
(`SC-PRIC-142`).

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-read-only-tenant-may-still-leave.test.js`
    - a read-only tenant leaving
        - is let through ending its subscription at once, an invoice unpaid notwithstanding
- `packages/nest/tests/a-return-does-not-end-at-once-for-an-earlier-withdrawal.test.js`
    - a tenant back while a feature withdrawn before is missing
        - ${what}: is offered nothing for it, and may not end at once
        - nor may the add-on that ended with the subscription
        - nor after a contract written a moment after the end, which ended as it began
        - nor after a trial that wrote no contract, whose end alone is on record
    - the right to end at once beside an end and a return
        - a feature withdrawn once the tenant is back opens it, beside one withdrawn before that
          does not
        - so does one that takes away an add-on booked once back, for that booking
        - an end taken back before its day keeps it: the agreement is the same
        - ended and not back, it is refused as ended rather than as never reached
        - an offer ${what}, for after the end: ${offered ? 'may' : 'may not'} end at once
    - a withdrawal around a return, with contracts and without
        - ${where}, announced ${when}: ${opens ? 'opens' : 'does not open'} the end at once
        - ${where}, back a second time, announced ${when}: ${opens ? 'opens' : 'does not open'} it
        - without contracts, ended and not back, it is refused as ended
        - without contracts, running on past an end that was never lifted, announced ${when}:
          ${opens ? 'opens' : 'does not open'} it
        - without contracts and without ends on record, every withdrawal opens it
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - what the tenant sees of a withdrawal
        - says what is reduced, and what may end at once
        - opens nothing before the date, and is gone once the withdrawal is lifted
        - ends the reduction with a change of plan or rhythm, and the right with the feature
        - says when a line a scheduled change brings begins, and reduces it once it runs
        - reduces the line held until the change, and the line it brings from then
        - says when the scheduled move of a booking brings the version that grants the feature
        - shows nothing to a subscription it did not reach
    - ending a subscription at once
        - ends it now with its record, then ends the contract and credits the unused rest
        - brings forward a cancellation declared for the end of the term
        - is refused, and nothing recorded, where the store cannot bring a declared end forward
        - is refused the same where the store names its end-now write as null
        - is refused as one that cannot be brought forward where only the declaration date names the
          end
        - is refused for a withdrawal it was not told of, or one not in effect now
        - is refused once it has ended, and where the plan no longer grants the feature
        - is open to a subscription reached through its special terms alone
        - where the store fails, nothing of it stays, and a second attempt ends it at its own moment
        - is refused where the cancellation moved meanwhile, and no end is on record
        - names what it still charges for the time before, with its days, before and after
        - shows what it would credit first, refused as the end would be
- `packages/nest/tests/a-subscription-ended-at-once-is-written-with-its-record.test.js`
    - a subscription ended at once: what the months cost
        - with DMS, ${what}: 32 is credited
        - it answers the credit it was shown, and that is the one the account writes
        - one cancelled for 1 December already: it is brought forward
        - asked for twice at once: ended and credited once, the other refused, and again has ended
          already
    - a subscription ended at once: what the installation keeps
        - ${what}: it ends, nothing is credited, and no contract is written
        - in one that keeps no account: it ends with its contract, and nothing is credited
- `packages/nest/tests/an-operator-withdraws-a-feature.test.js`
    - an end at once, sent by the run
        - is told where the subscription or the booking ended at its moment, and never where the end
          failed
- `packages/ui-vue/tests/a-tenant-is-told-of-a-withdrawn-feature.test.js`
    - ending at once
        - asks what the subscription would credit, and ends it, under the prefix given
        - ends one booking by its own path
        - a refused end is thrown to the card, and nothing is read again
    - reading the withdrawals again when one changes
        - reads them again once the withdrawal takes effect, and offers what opens then
        - reads them again once the withdrawal is lifted, and offers nothing more
        - reads them again once a scheduled change brings the line, and offers what opens then
        - asks again soon where the server has not reached the moment yet
        - reads nothing more once the page is gone
- `packages/ui-vue-tenant/tests/component/a-withdrawn-feature-is-told-beside-the-plan.test.ts`
    - ending at once while a feature is withdrawn
        - names what ends and what is credited before the click, and ends it on confirmation
        - ends one add-on by name, and says when nothing is credited
        - names what it still charges for the time before › above the credit, once: ${language}
        - names what it still charges for the time before › of an add-on as of the subscription
        - names what it still charges for the time before › and nothing of it where ${what}
        - names a change that is due and charged once it is made › before ${ends} ends: ${language}
        - names a change that is due and charged once it is made › and says nothing of it where
          ${what}
        - calls an add-on the withdrawal lists no line for an add-on, never by the number of its
          booking
        - keeps each plan line its own when the list is read again after an end
        - a refused question says why and offers no confirmation
    - the page of the tenant’s add-ons
        - tells of the withdrawal too, and reads the bookings again once one ended at once

<!-- END proof -->

### SC-CANC-027 — An ended subscription leaves the tenant a period to read and export before its deletion

🟡 _(Decided, not yet delivered.)_ 🔒 A subscription ends when its cancellation lands, whichever
path declared it: the tenant's own cancellation, one the application declares for a trial that ran
out unbought, or the operator's own path in the application (`SC-CANC-003`). SaaSiCat learns of it
within a quarter of an hour. The period is named in `config/saas.yaml`, with no default. Every
subscription that ends has one deletion day, recorded and told to the tenant: a cancellation the
tenant confirmed carries the day announced at confirmation (`SC-CANC-021`); one that ends without it
gets its day from the period, counted from the day it ended, or from the day SaaSiCat records the
end where that is later, so nobody is given less than the period's notice. A later change to the
period moves no day already recorded, and the one way to delete earlier is `SC-ADM-020`'s. From the
moment it ended until that day the tenant is read-only (`SC-ADM-062`); a new subscription before it
is `SC-CANC-039`'s, and how the deletion runs is `SC-PRIV-022`'s.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #337

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-ended-subscription-is-deleted-on-a-fixed-day.test.js`
    - the deletion day
        - is the first day after the period, counted from the day the subscription ended
        - is counted in the installation's days, not in UTC's
        - ${days} read-only day(s) delete on ${expected}
        - an end recorded on a later day counts from that day, so nobody gets less notice
        - an end recorded on the next day by a minute counts from the next day
        - an end recorded before it lands counts from the day it lands
    - an end read back from a store
        - takes its day from Prisma's date at midnight UTC and from Drizzle's text alike
        - says whether, and when, a new subscription lifted it
        - says what held its deletion past the day, or that nothing did
        - refuses half of what held its deletion, and a hold the platform does not keep
        - refuses a column that holds no day, naming it
- `packages/nest/tests/a-setting-comes-from-the-file.test.js`
    - the value the code runs on is the value in the file
        - the end of a subscription reaches its token from the catalogue
- `packages/nest/tests/a-trial-that-ran-out-is-ended-by-the-application.test.js`
    - a trial that ran out, ended by the application
        - lands at the trial’s end, and its end is recorded at once with the day its data goes
        - lets the entitlements, the contract and the audit log know, as a cancellation does
        - called again, answers the same end and writes nothing more
        - whose contract cannot be ended: the trial ends, no end is recorded yet, and called again
          it ends both
        - a trial ending this very moment has run out; one ending a millisecond later has not
        - refuses ${what}, and writes nothing
        - takes the cancellation the tenant declared in its trial once it has landed, without
          writing another
        - a trial its tenant cancelled, and was told a day for, ends with that day
        - refuses while the cancellation the tenant declared has not landed yet
        - refuses ${what}: the run records that end, not the trial's
        - leaves a trial its tenant cancelled after it ran out to the run, which records that end
        - refuses a converted trial whose paid term was cancelled meanwhile and has landed
        - refuses a tenant without a subscription
        - a trial that converted between the read and the write is left running, and nothing is
          recorded
        - a cancellation declared meanwhile with time still to run is no end yet
        - a trial another caller ended meanwhile ends at the moment stored, and tells nobody twice
        - refuses over a write port that cannot end a trial conditionally, naming the method
        - reads and writes across tenants, as a job of the application asks without a request
        - where the application names nobody, a job of the platform’s ended it
- `packages/nest/tests/an-ended-subscription-is-recorded-once.test.js`
    - the run that records the subscriptions that ended
        - records a landed cancellation once: its end, its deletion day, and the reason that holds
          its tenant
        - reads across tenants through the bypass
        - leaves a cancellation that has not landed yet, and records it once it has
        - reads a row written before the two dates separated by its first date
        - records nothing twice when it runs again
        - counts an end it learns of late from its own day, so nobody gets less notice
        - moves no day already recorded when the period changes
        - finishes what a run that stopped after holding the tenant left, without holding it twice
        - a run that read the subscription before its tenant came back records nothing, and holds
          the tenant no second time
        - a tenant that comes back while the run records its end is held no longer, and the run says
          so while it still holds it
        - a run that fails while holding the tenant records no end, so the next one records both
        - reads the ends a thousand subscriptions at a time, however many ended before
        - holds each subscription's own tenant, and no other
        - where nothing keeps the reasons, as in a module wired by hand, records the end alone
        - refuses to start over a port that cannot list the cancelled subscriptions, naming it
    - the quarter-hourly run
        - records nothing under a maintenance lock; the next run catches up
        - lets a failed run pass to the next one
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the configuration the ends need
        - serving tenants with nowhere to keep the ends, the start is refused, naming the rule
        - the bundle's store, or one named, is enough
        - without tenant billing, nothing is asked for
    - an installation that serves tenants
        - records the ends every quarter of an hour unless told not to
        - hands the run the add-ons booked, so they end with their subscription
        - refuses to start where the file says nothing of the end, naming the setting
    - the read-only period of a catalogue built in code
        - left out, the start is refused, naming the field
        - given as ${given}, the start is refused, naming the field
        - given as 1, the smallest the schema takes, the application starts
        - beside a member the schema does not know, the start is refused, naming the member
        - malformed, it is refused while the application starts, before any run could read it

<!-- END proof -->

(decided 2026-11-10)

### SC-CANC-028 — A new subscription before the deletion day keeps the tenant

🔵 _(Superseded on 2026-11-24 by `SC-CANC-034`.)_ 🔒 A tenant whose subscription ended can take out
a new one before its deletion day (`SC-CANC-027`). The new subscription lifts that day and the
read-only state, and its own end records a day of its own.

_Source:_ #276 · #337 (decided 2026-11-10)

### SC-CANC-034 — A tenant whose subscription ended can come back until its deletion day

🔵 _(Superseded on 2026-12-14 by `SC-CANC-039`.)_ 🔒 Until the day its end names, in the
installation's days, and while its deletion has not begun, the tenant's administrator can enter a
payment method and take out a new subscription at the catalogue's current terms, and a checkout
offer concluded for the tenant does the same (`SC-MKT-034`). The new subscription lifts the end, its
deletion day and the read-only state that end put the tenant in, in the moment it is concluded; an
invoice still unpaid keeps the tenant read-only until it is paid (`SC-PRIC-104`). From the deletion
day on, or once the deletion has begun, it is refused with a stable code. The new subscription's own
end records a day of its own.

_Source:_ #276 · #337 · #339 (decided 2026-11-17)

### SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too

🟢 🔒 Until the day its end names, in the installation's days, and while its deletion has not begun,
the tenant's administrator can enter a payment method and take out a new subscription at the
catalogue's current terms, and a checkout offer concluded for the tenant does the same
(`SC-MKT-034`). The new subscription lifts the end, its deletion day and the read-only state that
end put the tenant in, in the moment it is concluded; an invoice still unpaid keeps the tenant
read-only until it is paid (`SC-PRIC-104`). From the deletion day on, or once the deletion has
begun, it is refused with a stable code. The new subscription's own end records a day of its own.

A pilot, whose deletion the platform holds (`SC-PRIV-030`), can still come back from that day on,
until its deletion begins; the subscription the platform starts again for it is no pilot. Nothing
else that holds a deletion opens that way. A suspended tenant cannot come back, before the day or
after it. Where it is not known whether the subscription is a pilot, the tenant is offered no way
back from the day on, and is not told that the day has come.

While the platform holds the deletion, neither what the tenant is shown before it comes back nor a
refusal names a deletion day. A new subscription confirmed on a page that showed another day than
the one that applies by then, or none where one applies, or one where none does, is refused, and the
refusal names what applies.

Where it stops: the application marks a pilot and takes the mark off, and the platform holds no lock
on that mark. It is read again once the return holds the lock the beginning of a deletion takes. A
mark taken off by then has the day apply again; one taken off after that does not stop the return. A
page that does not say what it showed is not compared.

_Source:_ #276 · #337 · #339 (decided 2026-11-17, 2026-11-25 and 2026-12-14)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-return-beside-a-deletion.integration.test.js`
    - a held pilot coming back at the moment its deletion could begin, against PostgreSQL
        - the deletion first: the return waits for it and is refused, as the tenant is being deleted
        - the return first: the deletion waits for it and begins nothing, and the tenant is back
        - the mark taken off while it waits: the return reads the pilot once it has the lock, and is
          refused
- `packages/adapter-drizzle/tests/integration/an-operator-beside-a-deletion.integration.test.js`
    - the operator and whoever else decides about the tenant at that moment, against PostgreSQL
        - the tenant came back first: the operator waits, and there is no end to delete it after
        - the operator first: the return waits, and is refused as the tenant is being deleted
        - the run first as the day comes: the operator waits, and is told it has begun
        - the operator first as the day comes: the run waits, and begins no second deletion
        - two operators: the second waits, and one deletion has begun, with the first’s reason
        - a suspension first: the operator waits, and is shown the preview that names it
        - the operator first: the suspension waits, and is refused as the deletion has begun
- `packages/adapter-prisma/tests/integration/a-return-beside-a-deletion.integration.test.js`
    - a held pilot coming back at the moment its deletion could begin, against PostgreSQL
        - the deletion first: the return waits for it and is refused, as the tenant is being deleted
        - the return first: the deletion waits for it and begins nothing, and the tenant is back
        - the mark taken off while it waits: the return reads the pilot once it has the lock, and is
          refused
- `packages/adapter-prisma/tests/integration/an-operator-beside-a-deletion.integration.test.js`
    - the operator and whoever else decides about the tenant at that moment, against PostgreSQL
        - the tenant came back first: the operator waits, and there is no end to delete it after
        - the operator first: the return waits, and is refused as the tenant is being deleted
        - the run first as the day comes: the operator waits, and is told it has begun
        - the operator first as the day comes: the run waits, and begins no second deletion
        - two operators: the second waits, and one deletion has begun, with the first’s reason
        - a suspension first: the operator waits, and is shown the preview that names it
        - the operator first: the suspension waits, and is refused as the deletion has begun
- `packages/core/tests/a-cancellation-announces-its-deletion-day.test.js`
    - an announcement read back from a store
        - says whether, and when, a new subscription lifted it
- `packages/core/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - whether a tenant whose subscription ended can come back
        - in its read-only period it can
        - until the last moment before its deletion day, in the installation's zone
        - from the first moment of its deletion day on, it cannot
        - once its deletion has begun it cannot, even before the day
        - a suspended tenant cannot, whatever else holds: the operator lifts a suspension
        - a tenant whose subscription did not end has nothing to come back from
        - nor has one whose end was lifted already — it came back before
        - nor one whose end is not recorded yet
        - an invoice still overdue does not keep it from coming back
        - a suspension the operator lifted holds it back no longer
    - whether a pilot whose subscription ended can come back
        - ${when} it can
        - after the day whatever else holds it refuses as before, in the same order
        - after the day neither an overdue invoice nor a suspension lifted since keeps it
        - where it is not known to be one, the day opens nothing, and is not said to have come
    - the reason a return lifts
        - of a tenant that came back once and ended again, is the open one
    - whether its view offers the tenant to come back
        - to whoever may take out a subscription, while the rule lets it
        - to nobody else of the tenant
        - nowhere the rule refuses it
        - to a pilot after its deletion day as well, naming no day
        - to a pilot after the day it names every other refusal, and offers nobody else the way back
        - where ${what}, from the day on it offers no way back and gives no reason for it
- `packages/core/tests/an-ended-subscription-is-deleted-on-a-fixed-day.test.js`
    - an end read back from a store
        - says whether, and when, a new subscription lifted it
- `packages/nest/tests/a-change-counts-the-add-ons-that-run-on.test.js`
    - starting again after the end
        - is measured by the plan alone: the add-ons ended with the subscription
- `packages/nest/tests/a-checkout-offer-takes-an-ended-tenant-back.test.js`
    - a checkout offer for a tenant whose subscription ended takes it back
        - on 20 October: its contract is written, and the end and its reason are lifted as of then,
          by the offer
        - the last moment of the day before the deletion day is still in time
        - is audited as a return, naming the offer, its contract and the end it lifted, and no
          person
        - concluded already for the tenant, it answers the conclusion that stands and lifts nothing
          a second time
        - once deleted after a later end, the reason it lifted names the tenant’s administrator, not
          the operator
    - an offer for a tenant whose subscription ended with an add-on booked
        - takes it back without that add-on: not granted again, and not read as booked in another
          version
    - an offer for a tenant of which the platform holds the deletion past its day
        - a pilot is taken back: the end and its reason are lifted by the offer, and it is audited
        - where nobody can tell whether it is a pilot, it is refused as read-only, and the offer
          stays open
        - where the application takes the mark off between the checks and the lock, it is refused
          for the day, and nothing stays
    - an offer for a tenant that cannot come back is refused as a return is, and stays open
        - from midnight of the deletion day, naming the day
        - once its deletion has begun, as the tenant is told wherever it asks — before what the
          offer itself is asked
        - while the operator suspends it
        - where the application’s own writes fail: the end and its reason stay, the offer stays
          open, no contract
    - an offer whose own writes leave the subscription it takes back ended
        - is refused for the application’s developer, naming what `within` owes, and nothing stays
        - reads the subscription on the conclusion’s transaction, where `within` started it again
          before that commits
    - a tenant without an end concludes an offer as before
        - one in its trial: the contract is written, nothing is lifted or audited
        - one the operator suspends without an end: concluded, its suspension left as it is
    - an offer, a deletion and a return beside it lock one reason
        - the deletion first: the offer waits for it, finds the tenant being deleted and is refused
        - the offer first: the deletion waits for it, finds the reason lifted and begins nothing
        - a return through the route first: the offer waits for it, finds a contract in force and is
          refused
    - an application that composes the platform
        - concludes an offer through it that takes a tenant whose subscription ended back
        - refuses through it an offer that leaves the subscription of that tenant ended
- `packages/nest/tests/a-conclusion-reads-on-its-own-transaction.test.js`
    - an offer concluded where a query beside its transaction is refused
        - on ${where}, takes back a tenant whose subscription ended
        - on ${where}, takes back a pilot held past its deletion day, reading it on that transaction
        - on ${where}, leaves a suspension without an end as it is
        - on ${where}, is refused ${what}, and writes nothing
    - an application taking a tenant back in its own transaction
        - has everything read on that transaction
        - is refused on it from the deletion day, and nothing is lifted
- `packages/nest/tests/a-held-pilot-comes-back-after-its-deletion-day.test.js`
    - a held pilot that comes back after its deletion day
        - ${when}: its subscription runs from then, it is a pilot no more, and its deletion is
          lifted
        - the run that held its deletion deletes nothing once it is back
        - a later end has a day of its own and nothing of the first, and on that day it is deleted
        - is audited with the day its end named, and the pilot among the special terms that ended
        - an invoice still unpaid keeps it read-only for that invoice alone
    - after the deletion day whatever else refuses a return refuses a held pilot’s
        - one ${what}
        - one without a payment method where a gateway takes them
    - where nobody can tell whether the subscription is a pilot
        - because the application ${what}: after the day no way back, and nothing said of the day
        - before the day it comes back as anybody does, its preview naming no day
        - a read that fails is said to the operator by its code, without what it names, and one that
          answers is not
        - a read that fails on the transaction fails the return, before the day as well, and nothing
          stays
    - what a tenant whose deletion the platform holds is shown before it comes back
        - a pilot ${when}: the terms, and no deletion day
        - what
    - a return is confirmed against the day the page showed, or that it showed none
        - none shown and the deletion still held: it comes back
        - none shown, and the application took the mark off since: refused with the day that applies
          now
        - none shown, and the mark taken off since the day has come: refused for the day
        - a day shown, and the deletion held since: refused without one, in a sentence that has no
          hole
        - it is asked before the plan is: a page that showed neither the day nor the version on sale
          is told of the day
        - nothing sent: nothing is compared, whether a day applies or not
    - a held pilot that comes back in two tabs at once
        - the second, reading whether it is a pilot once the first is written, finds no end left and
          not a day that has come
- `packages/nest/tests/a-read-only-tenant-may-come-back.test.js`
    - a read-only tenant entering the payment method it comes back with
        - is let through until its deletion day, though no invoice is open
        - is refused from its deletion day on
        - is refused where it cannot come back, though read-only: its subscription runs
    - coming back through the route
        - its administrator comes back, and the check lets the request through
        - for the tenant the session names: a tenant in the body is no field of it
        - a user who is not its administrator is refused by the route’s guard
        - the operator acting as the tenant is refused, and nothing is written
        - a suspended tenant is refused by the check
        - a tenant being deleted is refused by the check
        - from its deletion day the check says why, naming the day
        - a tenant whose subscription runs has nothing to come back from
        - a page that showed another deletion day is refused with the day that applies, and nothing
          is written
        - a plan the catalogue does not sell is refused as the plan route refuses it
    - what the route shows before the tenant comes back
        - the terms with the days of the first period, and what stands in the way of the plan
        - from the deletion day, why not
    - whom the tenant’s state offers to come back
        - its administrator, until the deletion day
        - nobody else of the tenant, and not the operator
        - nobody from the deletion day, or while the tenant is suspended
    - a pilot whose deletion the platform holds past its day
        - enters a payment method and comes back through the route, its page having shown no day
        - its page having shown no day, it is refused with the day through the route once it is a
          pilot no more
        - the operator acting as it is refused, and nothing is written
        - its state offers the way back to its administrator alone, and names no day
        - its state read while it comes back beside it says neither a day nor that the day has come
        - where it cannot be read whether it is one, both requests are refused as read-only from the
          day on, and let through before it
    - the version the route reads from the body
        - the version the preview showed is kept, as a plan change keeps it
        - none at all passes, for the return to say whether it binds one
        - ${what} is refused
    - the deletion day the route reads from the body
        - that the page showed none is kept as that, and is not the same as saying nothing
        - ${what} is refused
- `packages/nest/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - a tenant that comes back before its deletion day
        - on 20 October: the end and its reason lifted, the subscription running on the version on
          sale, its contract in force from then
        - its contract is the catalogue of today, priced and granting what the version on sale does
        - is audited for the tenant, naming the end it lifted
        - a pilot that comes back is a pilot no more: its contract grants what it bought
        - limits and a price of the operator’s own end with it: its contract is the catalogue’s, and
          the audit names what ended
        - an add-on of the subscription that ended stays ended with it: the return grants it not,
          and no contract of it names it
        - an invoice still unpaid keeps it read-only for that invoice alone
    - the deletion day, in the installation’s days, is where coming back stops
        - the last moment of the day before is still in time
        - from midnight of the deletion day it is refused, naming the day, and nothing is written
    - a return that is refused writes nothing
        - once the deletion has begun, as the tenant is answered wherever it asks
        - while the operator suspends the tenant
        - where no end is recorded to come back from
        - a second time: the tenant came back already
        - where the contract cannot be written: the subscription, the reason and the end stay as
          they were
        - where the transaction fails as it ends: no contract stays either
        - a tenant without a subscriber is refused before anything is written, an add-on included
        - where a gateway takes payment methods and the subscriber has none in use
        - a plan sold only by a contract of its own, or one the catalogue does not sell
        - where a contract came to run while the return was being taken out, which looking again
          resolves
    - with a payment method where a gateway takes them
        - a tenant whose subscriber has one in use comes back
        - without a gateway none is asked for
    - a return and a deletion beside it lock the same reason
        - the deletion first: the return waits for it, finds the tenant being deleted and is refused
        - the return first: the deletion waits for it, finds the reason lifted and begins nothing
    - two returns beside each other
        - the one that waited is refused, and ends no add-on the tenant booked once the other took
          it back
    - after it came back
        - a cancellation that lands again is recorded as an end of its own, with a day of its own
        - its export is no longer offered: no end stands
        - once deleted after a later end, the reason it lifted names the tenant’s administrator, not
          the operator
    - what the tenant is shown before it comes back
        - the catalogue of today: the version on sale, its price, its first period and the notice it
          is owed
        - an add-on of the subscription that ended costs nothing in it
        - from the deletion day, why not — and nothing is written
        - the price of the version it paid until then is not the one shown
    - the plan it comes back on is refused as a plan change to it would be
        - one whose limits the tenant’s use today exceeds, naming the quota, and nothing is written
        - a rhythm the plan is not sold in
        - measured against the version on sale, not the one it paid until then
        - a special contract it ended on is over, not left: it comes back on a plan of the catalogue
        - shown before it comes back, as a plan change’s preview shows them, without a price
    - the version it comes back on is the one its preview showed
        - named, and still on sale a millisecond before its successor, it is bound and priced
        - no longer on sale from its successor’s start, it is refused with the preview as it stands,
          and nothing is written
        - one that stops taking bookings between the check and the write is not bound, and nothing
          is written
        - naming ${what} is refused, naming the plan, and nothing is written
        - where the installation binds no version, its preview shows none and the return names none
    - taking the tenant back inside a transaction of the caller
        - lifts the end and its reason in it, and with it taken back, nothing is lifted
        - answers none where no end stands, and refuses from the deletion day
    - a way back of the application’s own that leaves the cancellation standing
        - the run records no end of it and holds the tenant no second time, and says why, naming the
          subscription
        - nor does the run after it, which says so again
    - a run that read the subscription before its tenant came back through the route
        - records no end and holds the tenant no second time, and has nothing to say
- `packages/nest/tests/an-ended-subscription-is-recorded-once.test.js`
    - the run that records the subscriptions that ended
        - a run that read the subscription before its tenant came back records nothing, and holds
          the tenant no second time
        - a tenant that comes back while the run records its end is held no longer, and the run says
          so while it still holds it
    - the add-ons of a subscription that ended end with it
        - a booking not cancelled ends at the end, and the end is recorded
        - one cancelled for a date after the end ends at the end as well
        - one that ended before it is left as it was
        - only one that began before the end is the subscription’s: one that began with the end is
          left as it is
        - a second run, and the end recorded again at once, change nothing
        - where one cannot be ended, neither the end nor the reason stands, and the next run records
          both
        - another instance ending the same bookings at the same moment leaves the end to be recorded
        - an end recorded at once, as for a trial the application ends, ends them the same way
- `packages/ui-vue/tests/a-tenant-comes-back-from-its-page.test.js`
    - what a tenant would come back on
        - is asked for the plan and the rhythm chosen, under the prefix the app gives, and answered
          as the server says
        - is why it cannot, where the server says so
        - answered with neither terms nor a refusal, is an error rather than terms nobody stated
    - taking the return out
        - sends the version and the deletion day the preview showed, and every reader of the state
          reads it again
        - names no version where the installation binds none
        - says that the preview named no deletion day, rather than leaving it out
        - sends the amount the preview named as due, or that it named none, and nothing where it
          states none
        - refused, reaches the caller with its code and the preview as it now stands, and the state
          is read again
        - a reader whose page is gone is not told
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - the banner offers to subscribe again
        - to whoever the server says may, and to nobody else
    - before confirming, the tenant reads what it comes back on
        - the price, the first period, the notice and the deletion lifted, each day the server's
        - with an invoice still unpaid, that it keeps the account read-only until it is paid
        - what stands in the way of the plan, which keeps the confirmation locked
        - an invoice address with gaps: the fields by their names, and where to add them
        - directly above the confirmation, outside what scrolls, and announced
        - where the server says it cannot tell yet, that the account is read-only, and no day
        - where the server says it cannot come back, why, naming the day
    - without a payment method, it is entered first
        - by a user holding the billing permission, here, and the confirmation stays locked until
          then
        - by whoever looks after billing, which a user without the permission is told
    - confirming
        - sends the version and the deletion day shown, closes the dialog, and the banner goes
        - where the preview names no deletion day, since only the platform holds it, says nothing of
          a deletion it was never told and says so when it confirms
        - in German, the deletion it lifts on the day told, and nothing of one where no day was told
        - in %s, a notice of %i days
        - with an invoice still unpaid, the banner stays for it alone
        - refused because the deletion day came after it was opened: says why with the day, and the
          state is read again
        - refused because the plan changed since: shows it as it stands, and the next confirmation
          sends its version
        - where the preview names no deletion day, since only the platform holds it, says nothing of
          a deletion it was never told and says so when it confirms
        - in German, the deletion it lifts on the day told, and nothing of one where no day was told
    - the dialog, by keyboard
        - is named by its title, takes the focus, and Escape closes it and gives the focus back
    - the plan section of an ended subscription
        - offers it where the server says this reader may, and opens the dialog on the plans it read
        - does not offer it where the server says not
        - a header told nothing offers nothing
- `examples/notesapp/tests/integration/a-tenant-comes-back-before-its-deletion-day.integration.test.mjs`
    - a tenant of the notes app comes back before its deletion day, on PostgreSQL
        - its trial ended, it comes back on STARTER, and the end of the new subscription has a day
          of its own

<!-- END proof -->

### SC-CANC-036 — A tenant that cannot come back because a contract still runs is told so

🟢 🔒 Where a contract of the tenant runs on although its subscription ended, the tenant cannot take
out a new subscription (`SC-CANC-039`), and it is told before it confirms anything: that a contract
still runs and that its provider can end it, with a stable code of its own. Where the way back would
be offered, this sentence stands instead. The message for the operator names the contract to end. A
contract concluded while the tenant confirms is a different refusal, after which looking again is
enough.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - a contract that still runs although the subscription ended
        - keeps the tenant from coming back, and is named last: whatever else holds it says more
        - is named to whoever may take out a subscription, in place of the way back
        - is left out for anybody else, where the way back is open, and where no end is recorded
        - every other refusal is named the same way
- `packages/nest/tests/a-read-only-tenant-may-come-back.test.js`
    - while a contract of the ended subscription still runs
        - its administrator is told why in place of the way back, and nobody else is
        - the check refuses the route with it, and entering a payment method as read-only
        - the state read while a return is concluded beside it names no contract as running
        - of a tenant whose subscription did not end, its contract is not asked for
- `packages/nest/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - a contract that still runs although the subscription ended
        - ${name}: refused before anything is written, naming the contract to the operator
        - one that ended by the moment of the return keeps nobody from coming back
        - the preview says it, with the deletion day that still applies
        - once the operator ended it, the tenant comes back
        - what refuses the return for good is said first: the deletion day, a suspension
        - the contract of a return concluded beside this one is not mistaken for it
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - a contract that still runs although the subscription ended
        - is said by the banner in place of the way back, with whom to ask
        - is said by the plan section in place of the way back
        - is not said of any other refusal, which the reasons above already say
        - found while the dialog is open: the preview says it and the confirmation is locked

<!-- END proof -->

### SC-CANC-044 — A cancellation declared before a late renewal lands where it would after one on time

🟢 💰 A period can be over while the application's renewal job has still to come. A tenant who cancels
in between leaves at the end of the period that runs by then, not at once: with a month at 49 paid to
1 December and no notice owed, a cancellation on 10 December takes effect on 1 January, and December
is charged, whether the renewal comes before the cancellation, after it or only after the end. The
notice is measured against the period that runs as well: where its last day to cancel has gone by,
the cancellation takes effect one period later. An add-on cancelled on its own ends with its period
that runs in the same way (`SC-BUN-103`).

Where it stops: a trial, a subscription without a period and an end made at once are not moved by a
renewal that is late, and the month such an end cuts short stays uncharged where no renewal had
opened it (`SC-PRIC-153`). A commitment the application wrote past the period counts until a renewal
writes its own, which ends with the period it opens (`SC-SUB-003`): before that renewal the tenant
leaves at the end of the longer commitment, after it at the end of the period.

The last day counts in full, where no notice is owed: on the day a period ended, at any hour, the
tenant still leaves with that period, also where a plan change was scheduled for its end
(`SC-CANC-045`), and pays nothing for the next. Every month up to that end is charged. Where an
add-on was booked since that end, the subscription ends as the cancellation is declared, an end made
at once (`SC-CANC-045`), and pays nothing for the next month either. This holds until something
opens or charges the next period: where the renewal has come on that very day already, or a plan
change that was due earlier is made first, the period it opened runs and counts, and so does one
that a change charged before it was refused (`SC-PRIC-153`). An add-on is cancelled in the same way
(`SC-BUN-103`).

_Source:_ #339 (decided 2026-12-27)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-before-a-late-renewal-lands-as-after-one-on-time.test.js`
    - a subscription cancelled before a late renewal
        - ${when}, ${name}: ends on ${ends.toISOString().slice(0, 10)}, ${plan}
        - with an add-on beside it, ${name}: both pay the month that runs, once
    - cancelled an hour after the date of a change asked for in between
        - ${what}, ${when}: ends on that date, December paid once
    - an add-on cancelled before a late renewal
        - ${when}, ${name}: ends on ${ends.toISOString().slice(0, 10)}, ${addOn}
        - one that records no period of its own ends with the plan’s that runs
        - and with the day the renewal counts from, where the row records no billing day
    - a subscription cancelled on the last day of a period no renewal has followed
        - ${what}, ${after}: ${ends.toISOString().slice(0, 10)}, ${plan}
        - after a downgrade asked for that same afternoon: the period that ended, and the change is
          never made
        - ${what} since the period ended: ${ends.toISOString()}, ${JSON.stringify(charged)}
    - an add-on cancelled on the last day of a period no renewal has followed
        - ${what}, ${after}: ${ends.toISOString().slice(0, 10)}
        - one without a period of its own, ${when}: with the plan’s, ${ends.toISOString().slice(0,
          10)}
        - whose next month a renewal opened that same afternoon ends with that one
        - ${name}: neither pays for the month after
    - what ends at once in between, as at any other time
        - ${what}
        - one the operator ends under a withdrawal: that moment, and December stays uncharged
- `packages/nest/tests/a-late-run-writes-what-a-daily-run-wrote.test.js`
    - an end declared after the row’s window was over, before the job came
        - ${what}: every month up to it, once

<!-- END proof -->
