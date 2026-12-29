---
title: Changing a plan
---

A plan change is where a tenant's money and a tenant's expectations meet, and both can be lost
quietly. The rules here decide two things: whether a change is allowed at all, and when it takes
effect. The second is the one that carries money, which is why the platform decides it rather than
the caller, and why the date a tenant saw is the date they get.

### SC-CHG-001 — The tenant says what to change to; the platform says when

🟢 Handing the timing to whoever is calling let a direct request end a yearly commitment the customer
was still inside. A wizard is not a guard.

_Source:_ #212 · release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-server-decides-when-a-change-lands.test.js`
    - a plan change is timed by the rules, not by the request
        - a caller asking for "immediately" on a deferred change is scheduled anyway
        - a caller asking for nothing on an immediate change still gets it today
        - the scheduled date is the preview's, not a second computation

<!-- END proof -->

### SC-CHG-002 — An immediate change may improve the service; it may not shorten the commitment

🟢 💰 Everything else waits for the term to end, which is where a shorter period may legitimately
begin.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-immediate-change-may-not-shorten-the-term.test.js`
    - an immediate change may not shorten the term
        - the matrix is complete
        - ${label} takes effect ${expected ? 'now' : 'at term end'}

<!-- END proof -->

### SC-CHG-003 — An immediate upgrade extends the running term, it does not restart it

🔵 _(Superseded on 2026-09-24 by `SC-CHG-020`.)_ 💰 The customer keeps the period they already paid
for, the higher plan runs inside it, and only the difference is charged for what is left of it. So
an immediate upgrade never lengthens the commitment.

_Source:_ #212

### SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid

🟢 💰 The period and the day the customer is billed on stay. The higher plan applies from today, and
only the difference is charged, for what is left of the period: Standard at 49 a month to Pro at 99
on day 15 of 30 costs 25.00 now, and the next renewal on the usual day charges 99. So an immediate
upgrade in the same rhythm never lengthens the commitment. A move into a longer rhythm is
`SC-CHG-021`.

_Source:_ #212 · #318

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - what changed while the renewal job did not run
        - an upgrade inside a month in between costs its difference for the rest of that month
- `packages/nest/tests/a-month-counts-to-where-it-ended.test.js`
    - an upgrade from 49 to 99 on 21 April
        - after an end at once on the 15th and a return on the 16th: 25 of the 30 days that began
          there
        - without a return: the ten days left of April
- `packages/nest/tests/an-add-on-a-change-ends-before-a-late-renewal-is-charged-to-that-day.test.js`
    - an add-on a change in the same rhythm ends once its period is over
        - when
- `packages/nest/tests/an-upgrade-before-the-renewal-costs-what-was-shown.test.js`
    - an upgrade in the same rhythm once the period is over
        - ${when}: ${order}
        - an add-on the plan includes is charged for the new month first and credited its rest
    - a newer version of the plan taken once the period is over
        - ${when}: ${order}
    - what is charged nothing now stays so once the period is over
        - in a trial, whatever window its row names
        - a newer version taken before a first period
        - a cheaper plan, which is made later
        - the plan it is on already, in the rhythm it is billed in
- `packages/nest/tests/an-upgrade-runs-inside-the-paid-period.test.js`
    - an immediate upgrade in the same rhythm
        - is charged the difference for what is left of the period
        - keeps the window and the billing day it runs in
        - is priced at what the contract bills, not at what the catalogue lists today
        - a contract that still names another plan prices nothing, and the catalogue does
        - where the subscription has no period yet, is charged a first period in full
        - opens a window where the subscription has none to run inside
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - the preview names what an upgrade is charged for
        - in the same rhythm: the difference for what is left of the period

<!-- END proof -->

### SC-CHG-021 — An immediate upgrade into a longer rhythm starts today, less the unused rest

🟢 💰 A year cannot run inside a month, so the new period begins on the day of the change and the day
the customer is billed on becomes that day. It is charged in full, less what is left of the period
it replaces at the price that was paid for it: Standard at 49 a month to Pro at 990 a year on day 15
of 30 costs 990 − 24.50 = 965.50. The rest only reduces this charge and is never paid out
(`SC-PRIC-109`).

_Source:_ #318

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-upgrade-runs-inside-the-paid-period.test.js`
    - an immediate upgrade into a longer rhythm
        - is charged the new period in full, less the unused rest of the old one
        - takes the unused rest at what the contract bills
        - starts its period today, so the billing day becomes today
    - the unused rest at its edges
        - on the first day of the period the whole of it is left
        - on its last day nothing is left, and the new period costs its price
        - a rest worth more than the new period makes it free, and nothing is paid out
        - a rest worth exactly the new period costs nothing and is not free
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - the preview names what an upgrade is charged for
        - into a longer rhythm: the new period in full, and the rest it is reduced by

<!-- END proof -->

### SC-CHG-004 — A yearly customer moving to a monthly higher plan gets it at the term end

🟢 They may have the monthly plan; they may not have it today, because starting it today would end
the yearly term they are inside. It is offered later rather than refused.

_Source:_ #212 · `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-immediate-change-may-not-shorten-the-term.test.js`
    - the deferred upgrade explains itself
        - a yearly customer choosing a monthly higher plan is told why it waits
        - the same upgrade on the same cycle happens now and says nothing

<!-- END proof -->

### SC-CHG-005 — A downgrade takes effect at the end of the term

🟢 💰 Never immediately.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-immediate-change-may-not-shorten-the-term.test.js`
    - a deferred change waits for the commitment, not just the period
        - the later of period end and minimum term is the effective date
        - without a commitment the period end still decides

<!-- END proof -->

### SC-CHG-006 — A deferred change lands at the later of the period end and the commitment

🟢 💰 A commitment that outlasts the period is what a notice period produces, and a change landing at
the period end would take effect inside it.

_Source:_ #212 · release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-immediate-change-may-not-shorten-the-term.test.js`
    - a deferred change waits for the commitment, not just the period
        - the later of period end and minimum term is the effective date
        - without a commitment the period end still decides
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

### SC-CHG-007 — A change scheduled for the term end may take any billing rhythm

🟢 The term ends on that date either way, so the rhythm of the plan that starts there is free.

_Source:_ #212

### SC-CHG-008 — A change that arrives later is the headline, and has to be acknowledged

🟢 Somebody who presses "upgrade" and then sees nothing change for eleven months has been told
something they did not read, and a line among the warnings is exactly where a reader does not
look. An acknowledgement of one date is not an acknowledgement of the next one.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-immediate-change-may-not-shorten-the-term.test.js`
    - the deferred upgrade explains itself
        - a yearly customer choosing a monthly higher plan is told why it waits
        - the same upgrade on the same cycle happens now and says nothing
- `packages/ui-vue-tenant/tests/component/a-later-change-is-acknowledged.test.ts`
    - a shorter cycle defers everything, and says so first
        - the block appears, led by what the customer does not get today
        - it offers the alternative rather than only describing it
        - the confirmation is locked until it is acknowledged
        - an ordinary upgrade shows none of it
        - a downgrade is a different sentence, not this one
    - a downgrade names what falls away, and when
        - the heading counts the features and dates the loss
        - every lost feature is listed, not just counted
        - the confirmation is locked until it is acknowledged
        - a downgrade that costs no feature says so instead of counting zero
    - a cycle change is acknowledged too
        - it says the rhythm changes later, and a new term starts then
        - the confirmation is locked until it is acknowledged
    - the dates stand out from the sentence around them
        - the effective date is set in bold, the rest is not
    - the day a change takes effect, from either side of it
        - what falls away does so from the first day, and what stays runs until the last
        - the preview names the first day the change applies
        - the confirmation names the first day the change applies, and the price is due from it
        - a trial pays regularly from its end, named by the last day the trial covers
        - and from the trial the change projects, where it projects one
    - keeping the yearly cycle re-asks rather than reusing the answer
        - the block disappears once the preview describes the new choice
- `packages/ui-vue-tenant/tests/component/plan-change-wizard.test.ts`
    - the wizard refuses a step it may not leave
        - no plan chosen: pressing next changes nothing
        - choosing the plan the tenant is already on is not a change
        - a different plan advances
    - the next button says whether it will do anything
        - no plan chosen: the button is disabled
        - the plan the tenant is already on: still disabled
        - a different plan: enabled
        - on the preview step it follows the blockers
    - focus follows the step the tenant is now on
        - advancing moves focus to the new heading
        - a refused move leaves focus alone
    - the progress list says where the tenant is without relying on colour
        - exactly one step is marked current, and it carries a word
    - a preview or a change that fails says why
        - the preview, ${failed}
        - the change, ${failed}
    - the confirmation binds the version it showed
        - it sends the version of the preview on screen
        - refused because the plan changed, it shows the plan as it stands and says why
    - a change blocked at the moment it is made
        - lists each reason the refusal carries under why it was refused
        - names the quota and the plan as the wizard shows them, whoever built its strings
        - does not show an earlier refusal’s reasons while the next attempt is under way
    - a refused change always says why
        - a body with no code and a list of messages is said as a sentence of the catalogue

<!-- END proof -->

### SC-CHG-009 — The date the tenant was shown is the date the change is made on

🟢 💰 A confirmation quoting a date that has moved since it was shown is refused rather than silently
applied. A wrong date here is a year of somebody's money, and the page can ask again in a second.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-confirmed-date-is-the-one-that-applies.test.js`
    - the confirmed date is the one that applies
        - a matching expectation goes through
        - a stale one is refused, and the answer carries the new date
        - no expectation still works
- `packages/ui-vue-tenant/tests/component/plan-change-wizard.test.ts`
    - the wizard refuses a step it may not leave
        - no plan chosen: pressing next changes nothing
        - choosing the plan the tenant is already on is not a change
        - a different plan advances
    - the next button says whether it will do anything
        - no plan chosen: the button is disabled
        - the plan the tenant is already on: still disabled
        - a different plan: enabled
        - on the preview step it follows the blockers
    - focus follows the step the tenant is now on
        - advancing moves focus to the new heading
        - a refused move leaves focus alone
    - the progress list says where the tenant is without relying on colour
        - exactly one step is marked current, and it carries a word
    - a preview or a change that fails says why
        - the preview, ${failed}
        - the change, ${failed}
    - the confirmation binds the version it showed
        - it sends the version of the preview on screen
        - refused because the plan changed, it shows the plan as it stands and says why
    - a change blocked at the moment it is made
        - lists each reason the refusal carries under why it was refused
        - names the quota and the plan as the wizard shows them, whoever built its strings
        - does not show an earlier refusal’s reasons while the next attempt is under way
    - a refused change always says why
        - a body with no code and a list of messages is said as a sentence of the catalogue

<!-- END proof -->

### SC-CHG-010 — Every refusal the preview shows is also enforced where the change is made

🟢 A caller that skips the preview meets the same answer. A refusal only the client honours is not
enforcement.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-counts-the-add-ons-that-run-on.test.js`
    - the plan route
        - makes a change whose usage the plan and the add-on hold, under a contract that grants both
        - refuses one whose usage they do not hold, and changes nothing
- `packages/nest/tests/plan-change-preview.test.js`
    - preview returns UPGRADE STARTER→STANDARD with proration and feature diff
    - a preview with no add-on beside the change ends none, and leaves the whole charge to pay
    - preview returns DOWNGRADE STANDARD→STARTER with users blocker when usage too high
    - preview blocks ENTERPRISE as a self-service target
    - the self-service refusal names the plan and says what to do about it
    - ${code}: says what the change does to the data, and promises nothing beyond it
    - from ${from} to ${to}, where LEGACY is no longer marketed: ${changeType}
    - preview NOOP when plan and cycle are identical
    - preview returns CYCLE_CHANGE on MONTHLY→YEARLY at the same plan
    - limitsCheck renders the union of quota keys from limits, target plan and usage
    - a plan the operator publishes after the service was built
        - is found, ranked and priced by the plans as they stand now
        - a changed price is the one the proration charges
        - a retired plan is refused as not in the catalogue
    - a plan without a price for the rhythm asked for
        - is blocked, naming the plan and the rhythm, in words both languages can build
        - is not blocked in the rhythm it does carry a price for
        - a plan on request is blocked in either rhythm
        - a plan that is not marketed is left to the special contract that prices it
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
- `packages/nest/tests/the-plan-preview-sees-the-bookings.test.js`
    - the plan-change rule reaches the bookings in a real container
        - a yearly add-on blocks a move to monthly when the module is composed normally
        - it asks as of the day the change lands, not today
        - nothing booked, nothing blocked
- `packages/nest/tests/the-server-decides-when-a-change-lands.test.js`
    - a plan change is timed by the rules, not by the request
        - a caller asking for "immediately" on a deferred change is scheduled anyway
        - a caller asking for nothing on an immediate change still gets it today
        - the scheduled date is the preview's, not a second computation

<!-- END proof -->

### SC-CHG-011 — A decision taken against one state is not written into another

🟢 If the subscription changed in between — a cancellation arriving, for instance — the request is
refused and nothing is written, and the caller is told to look again.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-is-a-boundary.test.js`
    - a cancellation arriving while a plan change is being decided
        - the immediate change is refused rather than written over it
        - and so is the scheduled one
        - while an unchanged subscription is written as decided
    - a boundary that passes while the request is being decided
        - is refused rather than written a moment late
- `packages/nest/tests/a-plan-change-and-its-contract-are-one.test.js`
    - a plan change made at once, whose contract cannot be written with it
        - is told to look again where what the contract was composed from moved
- `packages/nest/tests/a-scheduled-change-comes-due-with-its-contract.test.js`
    - a scheduled change whose contract was composed from what moved since
        - is decided again in the same run, and made
        - is made at the third decision, the last of a run
        - stays due where it moved before each of three, and is audited as moved

<!-- END proof -->

### SC-CHG-012 — A tenant cannot move to a plan whose limits their usage already exceeds

🔵 _(Superseded on 2026-12-14 by `SC-CHG-035`.)_ They are told which limit and by how much, and
reduce usage first.

_Source:_ `docs/reference/error-codes.md`

### SC-CHG-013 — A change that removes features warns, it does not refuse

🟢 The tenant is told how many they lose, and that existing data is kept and comes back on upgrading.
Somebody deciding whether to downgrade is deciding whether they lose their work, and the answer is
no.

_Source:_ `docs/reference/error-codes.md`

### SC-CHG-014 — Nothing starts after the end, and nothing sells a period the end cuts short

🟢 A change scheduled before a cancellation must not come due after it and restart a term that is
over, and an immediate change on a subscription that is ending opens no fresh period. A
cancellation that has not yet landed refuses nothing, though: a customer who bought a further
period by cancelling late may still choose the plan they spend it on.

_Source:_ #219 · release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-is-a-boundary.test.js`
    - a subscription that has ended
        - refuses a plan change instead of charging for one
        - while a running one still changes plans
    - a cancellation still to come
        - lets the plan change, and does not sell a term it cuts short
        - while an uncancelled subscription does get a fresh term
    - a change scheduled before the customer cancelled
        - is declined once the cancellation has taken effect
        - but a cancellation still to come declines nothing
        - and an uncancelled subscription is applied as before
- `packages/nest/tests/every-way-a-tenant-meets-the-end.test.js`
    - a change and a cancellation on the same day
        - the ending wins, exactly at the moment they meet
        - and a minute earlier the change still happens

<!-- END proof -->

### SC-CHG-015 — A cancelled subscription cannot change its billing rhythm

🟢 The plan may still move on the rhythm it was sold in. What may not move is the rhythm the ending
was calculated in.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-is-a-boundary.test.js`
    - a cycle change while a cancellation is outstanding
        - the preview says so before the reader has decided anything
        - and an ended subscription is refused outright, not merely locked
        - and says nothing when the cycle stays
        - is refused, because the ending was calculated in the old rhythm
        - while the plan still moves on the cycle it was sold in
        - and an uncancelled subscription may change cycle freely

<!-- END proof -->

### SC-CHG-016 — A plan cannot be changed while onboarding is still running

🟢

_Source:_ `docs/reference/error-codes.md`

### SC-CHG-017 — Choosing the plan and rhythm already in force is refused as no change

🟢 Rather than being applied as one and producing a charge.

_Source:_ `docs/reference/error-codes.md`

### SC-CHG-018 — Every blocker and warning carries values a client can rebuild the sentence from

🟢 The number used, the limit, the quota, the plan name — beside the code rather than inside a
finished English sentence. Without them a client holding the code would have to parse prose for
the numbers.

_Source:_ #243

### SC-CHG-019 — A plan is booked only in a rhythm it carries a price for

🟢 💰 A plan without a yearly price is a monthly plan, and one without any price is sold on request.
Choosing such a plan in a rhythm it has no price for is refused with `PLAN_NOT_SOLD_IN_CYCLE`
before the change is confirmed, whether it is a plan change or the first choice after sign-up, and
no contract is recorded for it — rather than the plan being charged at nothing, or at a multiple of
its monthly price. The tenant's page offers no such choice. A plan that is not marketed is sold
under a special contract whose price the catalogue does not hold, and is outside this rule.

_Source:_ #284

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plan-change-preview.test.js`
    - a plan without a price for the rhythm asked for
        - is blocked, naming the plan and the rhythm, in words both languages can build
        - is not blocked in the rhythm it does carry a price for
        - a plan on request is blocked in either rhythm
        - a plan that is not marketed is left to the special contract that prices it
    - a subscriber on an older version of the plan
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          priced from that version, with its quotas and features, and named by it
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          at the version they are bound to where that is on sale
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          as no change only where they are on that version already
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          by the year, which that version is sold in or not: ${what}
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a plan without a price for the rhythm is refused before the previous contract is closed
- `packages/ui-vue-tenant/tests/component/the-configurator-sells-what-is-priced.test.ts`
    - a plan without a price for the chosen rhythm
        - says so on its card, cannot be chosen, and the order cannot be sent
        - is not sent when the summary emits without its button
        - becomes a plan again in the rhythm it is priced for
        - an add-on priced in the other rhythm only says so and cannot be chosen

<!-- END proof -->

### SC-CHG-022 — A scheduled change to another plan binds the version it was quoted at

🟢 💰 The plan-change preview names the version of the target plan it prices, and a change scheduled
for a later date records it. When the change comes due, that version is bound, not whichever is in
effect that day: a version published in between reaches the customer as an offer, never through a
change they already confirmed at another price. A change that keeps the plan keeps the version bound
(`SC-SUB-024`). Where no repository reads plan versions there is nothing to record, and the version
in effect when the change comes due is bound.

_Source:_ #348

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-operator-runs-the-plan-catalogue.integration.test.js`
    - a tenant's own writes
        - a change that leaves the plan as it is › a change to another plan is scheduled with the
          version it was quoted at, and bound to it
- `packages/adapter-prisma/tests/prisma-tenant-subscription-write.test.js`
    - PrismaTenantSubscriptionWriteAdapter
        - a change to another plan › is scheduled with the version it was quoted at, and bound to it
          when it comes due
- `packages/nest/tests/pending-plan-materialization.test.js`
    - a scheduled change to another plan binds the version it was quoted at
- `packages/nest/tests/plan-change-preview.test.js`
    - a subscriber on an older version of the plan
        - is quoted a change at a version the change can name › another plan at the version on sale
          now, priced from that version and named by it
        - is quoted a change at a version the change can name › the plan it stays on at the version
          kept
        - is quoted a change at a version the change can name › none where nothing reads versions,
          priced from the catalogue
- `packages/nest/tests/the-server-decides-when-a-change-lands.test.js`
    - a scheduled change records the version it was quoted at
        - another plan: the version the preview priced
        - the same plan: none, so the version bound by the day it comes due is kept
        - the same plan bound to no version: the version on sale it was quoted at
        - an immediate change binds the version its preview showed, and no other
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a scheduled change learns the version it was quoted at
        - a change to another plan is given the version live now; the rest are left empty
        - a plan stored by its row id is found through its key, as the Prisma adapter's
          normalized-plan-id binding stores it
        - a schema with no plans table is matched by key alone
        - the version stood for is the one on sale by its dates, as the platform reads them
        - a session in ${zone} reads ${what} as the UTC it is stored in
        - a schema from before the version dates chooses as the platform does without them
        - a second run pins nothing published since the first

<!-- END proof -->

### SC-CHG-023 — A plan change binds the version its preview showed, or nothing

🟢 💰 A plan change names the version its preview showed, and the platform reads the preview
again when the change is submitted: it changes only while that version is still the one on
sale, and binds that version and no other. Where another went on sale in between — a successor
whose start passed while the page was open — the change is refused and carries the preview as it
now stands, so nobody is bound to a price or terms they were not shown. A change scheduled for the
end of the term is held to the same (`SC-CHG-022`). A change that keeps the plan on a subscription
bound to a version keeps that version and names none; one bound to no version names the version on
sale like any other.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-binds-the-version-its-preview-showed.test.js`
    - a change to another plan
        - naming the version on sale is made, at that version and no other
        - naming a version no longer on sale is refused, and shown the preview as it stands
        - naming no version is refused where the preview names one
        - scheduled for the term end is refused the same way, and recorded at the version named
        - whose version stops selling between the check and the write changes nothing
    - a change of rhythm on a subscription bound to no version
        - names the version on sale, and binds that one and no other
        - naming none is refused
        - naming a version no longer on sale is refused
- `packages/nest/tests/the-server-decides-when-a-change-lands.test.js`
    - a scheduled change records the version it was quoted at
        - an immediate change binds the version its preview showed, and no other
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - a plan change names the version its preview showed
        - the version goes into the body beside the plan and the rhythm
        - a change with no version to name sends none, rather than a null
        - the add-ons the preview said end go beside it, an empty list too
- `packages/ui-vue-tenant/tests/component/plan-change-wizard.test.ts`
    - the confirmation binds the version it showed
        - it sends the version of the preview on screen
        - refused because the plan changed, it shows the plan as it stands and says why

<!-- END proof -->

### SC-CHG-024 — A plan change is refused while a booked add-on cannot run on the target plan

🟢 💰 Every add-on still booked on the day a plan change lands has to be able to run on the target
plan: allowed there, priced there in the rhythm it is billed in, and in no longer a rhythm than the
plan's. That holds for a change the tenant makes, at once or for the end of the term, for the plan
chosen at onboarding, which applies at once, and for the early switch to the replacement of a
retirement. Otherwise the change is refused, naming the add-on and the earliest day it could end;
once the add-on is cancelled, a change taking effect on or after that day goes through. A change
that lands at the end of the term is asked about that day, so an add-on cancelled to end by then
does not stand in its way.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - the free switch before the date
        - is refused while an add-on running today cannot run on the replacement’s plan
        - goes through with the add-ons the replacement’s plan can carry
- `packages/nest/tests/onboarding-subscription.test.js`
    - onboarding, and an add-on still running today
        - is refused where the add-on ends before the trial does, but after today
        - goes through once the add-on has ended
- `packages/nest/tests/the-plan-preview-sees-the-bookings.test.js`
    - the plan-change rule reaches the bookings in a real container
        - a yearly add-on blocks a move to monthly when the module is composed normally
        - it asks as of the day the change lands, not today
        - nothing booked, nothing blocked
    - a plan change, and the add-ons booked, in a real container
        - an add-on sold for Pro only blocks a move to Basic
        - an add-on with no price on the target plan in its rhythm blocks the move as well
        - an add-on the target plan can carry does not block it
        - a booking cancelled to end before the change lands does not block it
        - it names the day a cancelled booking ends, where that comes after the change lands
        - it names the end of the subscription where a cancelled booking would outlast it
        - it names the earliest day the add-on could end: the later of its period and its commitment
    - a module wired by hand
        - refuses to start with the bookings and without the add-ons they name

<!-- END proof -->

### SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest

🔵 _(Superseded on 2026-12-24 by `SC-CHG-039`.)_ 💰 A tenant who moves to a plan that already includes
an add-on they pay for does not pay for it twice, and need not cancel it first. Where a plan change
made now — the tenant's change, or the plan chosen at onboarding — moves the subscription onto
another plan, every add-on running beside it, cancelled for later or not, that the new plan holds
whole together with the add-ons that stay ends at that moment, whatever its minimum term, also one
that was held twice before. Where two add-ons are held whole only each with the other, the dearer
per month ends and the other stays, the older ending where they cost the same, so no feature is
lost. What is left of the period charged for an ended add-on is set off, as a line of its own, on
the invoice of the change, or on one of its own where that period was charged in another currency:
Standard at 49 to Business at 99 on day 15 of 30, with DMS at 15 a month running, costs 25.00 less
7.50 for DMS, so 17.50. A rest greater than what the change costs becomes a credit the operator pays
out (`SC-PRIC-083`). The contract the change writes names each add-on it ended, and the preview
names each with what it credits, what is left to pay and what goes to the account. An add-on runs on
where it brings a feature the plan lacks, or a quota — then the preview says that the plan already
includes its features. A change that keeps the plan — of rhythm, or an onboarding onto the plan the
subscription is on — ends nothing, and neither does a change that is refused (`SC-CHG-024`). Where
the contract of the change cannot be written, the plan goes back, and the add-ons with it where the
booking store can put a cancellation back; where the change cannot be taken back either, they stay
ended and are credited under the contract the account writes for it. Where an add-on's cancellation
moved between the preview and the change, nothing changes, and the tenant's plan change wizard asks
for the preview again. Where the booking store cannot end an add-on cancelled for later early, it
runs to its day, and the preview names that day, paid for twice until then. Nothing is credited
where nothing was charged, as in a trial, or where the installation keeps no account of charges.

_Source:_ #539

### SC-CHG-030 — Taking a newer version, or a replacement early, ends each add-on it includes

🔵 _(Superseded on 2026-12-28 by `SC-CHG-049`.)_ 💰 A subscriber who takes a newer version of their
plan at once (`SC-SUB-021`), or moves to the replacement of a retired version before its date
(`SC-SUB-032`), does not pay twice for an add-on that version includes. Every add-on running beside
the plan that the version taken holds whole together with the add-ons that stay ends at the moment
the version is bound, chosen and credited as a plan change made now chooses and credits them
(`SC-CHG-039`). Its rest is set off, on the invoice of the switch, against what the switch costs —
the difference between what the contract in force bills for the plan and the price of the version
taken, for what is left of the period: a version that costs 3.00 more for the rest of the period,
taken with 7.50 left of DMS, leaves nothing to pay and 4.50 for the account. A switch to a
replacement costs nothing more until the retirement's date (`SC-PRIC-062`), so all it credits goes
to the account. The offer and the terms of the early switch say before they are taken which add-ons
end and what each credits, what is left to pay and what goes to the account, which add-on cancelled
for later runs to its day, paid for twice until then, and which stays for the quota it adds. The
page names the add-ons it showed when the switch is taken, and a switch that would end others by now
is refused with the offer or the terms as they stand, and nothing is written. An offer that takes
something away waits for the end of the term, and ends nothing when it is taken. Where an add-on's
cancellation moved, or the booking store failed, while the add-ons end, nothing of the switch is
written (`SC-BUN-098`); where the contract of the switch cannot be written, the subscription is on
the version it had and the add-ons run on; where an early switch can be put back by neither its
contract nor the retired version, its add-ons stay ended and are credited under the contract the
account writes. A version taken in a trial ends them with nothing to credit.

_Source:_ #539

### SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect

🟢 💰 A plan change scheduled for a later date, and a newer version taken that waits for the end of
the term, cancel nothing when they are scheduled: an add-on the target will include runs, and is
charged, until the new plan is there. The run that makes the change (`SC-CHG-037`) ends, with the
day the change takes effect (`SC-CHG-040`) and never before the booking began, every add-on running
beside the plan that the target then holds whole together with the add-ons that stay — chosen as a
plan change made now chooses them (`SC-CHG-054`), and read on that day, not when the change was
scheduled. Where the run comes late, an add-on booked after that day counts from its booking: what
it includes ends then, and is credited as of then, not on the invoice of the change. One cancelled
or ended since that day holds nothing any more, so another that only it included runs on, or ends
with a later booking. The contract of the change names each add-on ended, and a period charged for
it from that day on, as where the run comes late, is credited on the invoice of the change;
otherwise nothing is left to credit, since the day ends a period. Before the change is scheduled,
the preview and the version offer name each add-on that will end, with the day and without an
amount, and each one cancelled for later that will run to its own day; the page sends the add-ons it
showed, and a change that would end others by now is not scheduled. Where the add-ons cannot be read
or ended, or the contract cannot be written, the change stays due as it was with every add-on
running, so a tenant whose change is overdue has lost neither the add-on nor the new plan it was
promised with it; the audit entry of a change not made says `add-ons-not-ended` where that was why.
A change of rhythm alone ends nothing. Where one is scheduled in place of a change of plan, due or
not, the add-ons a retirement's move had left to a change of plan are weighed as it is scheduled,
beside the plan that stays (`SC-SUB-061`). Until the change is made, an add-on the plan ahead will
hold whole together with the add-ons that stay is not booked, and its cancellation is not undone
(`SC-BUN-075`).

_Source:_ #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-covered-add-on-is-not-booked.test.js`
    - undoing the cancellation of an add-on, which books it again
        - goes through once the change it was cancelled for is replaced by one to a plan that does
          not hold it
    - an add-on a plan ahead holds whole only with an add-on that stays
        - cannot have its cancellation undone
        - is not booked, and its preview gives the same refusal
        - is refused all the same where the add-on beside it gives the feature up after the move:
          the refusal asks of the day alone
        - has its cancellation undone where the add-on beside it ends before the move
        - has its cancellation undone where the add-on beside it is cancelled for after the move,
          and so holds nothing
        - has its cancellation undone where the plan ahead and that add-on hold it in part
        - has its cancellation undone, and is booked, where no change is scheduled
- `packages/nest/tests/a-late-run-weighs-each-add-on-from-its-booking.test.js`
    - Plus, which holds DMS, booked after the date of ${due}
        - costs what it does on the day: made ${when}
    - an add-on that ${due} holds only with one booked after its date
        - ends as that one is booked: made ${when}
    - add-ons booked after the date of ${due}
        - count each from its own booking: one is held whole with the next
        - end none where one was cancelled since, which is gone on a day of its own
        - what
    - the contract of a late change names an add-on for the days it ran, and when it ended
    - an add-on ended as of a later booking is credited as of then, not on the invoice of ${due}
    - an add-on booked after the dates of ${what}
        - counts beside the plan of the change alone: made ${order}
- `packages/nest/tests/a-scheduled-change-ends-what-it-includes-when-it-takes-effect.test.js`
    - the preview of a change scheduled for the end of the term names what will end then
        - DMS ends on 1 November 2027, with nothing credited and nothing charged now (Example O)
        - a downgrade whose plan still holds DMS names it as ending at the end of the term
        - a change of rhythm alone keeps the version, and names nothing it held twice before
        - an add-on the plan includes only in part stays, with no hint
        - an add-on that adds to a quota stays, and the preview says the plan holds its features
        - an add-on its own retirement moves, by then, onto a version the plan includes only in part
          is not named
        - one its retirement moves only after then is named as ending
        - one cancelled for an earlier day is gone by then, and is not named
        - one cancelled for a later day the store cannot bring forward runs on to it, paid twice
        - a subscription that ends by then takes its add-ons with it: nothing is named
    - scheduling the change cancels nothing
        - DMS runs on uncancelled, and the answer names no add-on
        - a change that would end others than shown is refused, and nothing is written
        - a change made now that would end others than shown is refused the same way, and nothing is
          written
    - the run that makes the change ends the add-ons it includes on its day
        - DMS ends on 1 November 2027, its end is recorded and named in the contract of the change,
          and nothing of it is billed from then (Example O)
        - a run that comes days late ends DMS on the day all the same, whose month from then was
          charged by no renewal before it
        - a month of DMS that began before the day is credited from it on the invoice of the change,
          however late the run comes
        - one held by a minimum term past that day ends all the same
        - one cancelled after the change was scheduled, for a later day, has that day brought
          forward
        - one cancelled for a later day that the store cannot bring forward runs to that day, and
          nothing is recorded
        - one booked after the day, before a run that comes late, ends when it began and never
          before
        - one that could not run beside the new plan ends with the change, and holds it up no day
        - one cancelled after the change was scheduled, for an earlier day, is left as it is
        - an add-on the plan ${what} runs on
        - a change of rhythm alone ends nothing it held twice before
        - a change that replaced the one which would have ended DMS ends nothing, and leaves nothing
          cancelled
        - a newer version of the plan that takes something away ends DMS it includes, on its day
        - a second run ends nothing more and records nothing more
    - a change whose add-ons cannot all be ended stays due, with the old plan and every add-on
        - where the contract cannot be written, neither the change nor the end of DMS is; the next
          run makes both, recording the end once
        - a booking another request cancelled first leaves the change due for the next run, and
          nothing changed
        - add-ons that cannot be read ${whose} leave the change due, unwritten, recorded as
          ${reason}
        - a store that fails leaves the change due with DMS running, and the failure is recorded;
          the run does not throw
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - the offer of a newer version names the add-ons taking it ends, and what each credits
        - one that takes something away waits for the term, credits nothing, and names DMS as ending
          then
        - taking one that takes something away cancels nothing: DMS runs until the switch takes
          effect
        - taking it while the page showed other add-ons is refused, and nothing is written
        - one that takes something away names the last day of one cancelled for after it that the
          store cannot bring forward
        - one that takes something away names no add-on that adds to a quota as ending, and names it
          as kept for it
- `packages/nest/tests/an-add-on-runs-until-the-scheduled-change-is-made.test.js`
    - an add-on a scheduled change will include, while the change stays due past its day
        - keeps its features: scheduling cancelled nothing
        - keeps its features where the contract was written again in between, and the run refused on
          the day
        - ends on the day the change was scheduled for once a later run makes it, with the plan
          granting its features from then
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - a plan change names the version its preview showed
        - the add-ons the preview said end go beside it, an empty list too
- `packages/ui-vue-tenant/tests/component/a-newer-version-is-offered-beside-the-plan.test.ts`
    - what taking an offer that takes something away does to the add-ons beside the plan
        - names the add-on that ends on the day the switch takes effect, and no amount
        - names the last day of one cancelled for after it, which runs on to that day
        - taking it sends the add-ons the card said end and the kind of offer it showed, for the
          server to check
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - a change scheduled for later says which add-ons end on its day
        - an add-on the plan will include: one sentence with the day, said once, and no amount
        - in German, in the formal address, with the day as the application writes it
        - one cancelled for a day after the change runs on to it, and says so once
        - where no add-on ends, the preview reads as it did, from this server and an older one
        - a change made now with nothing to credit still ends the add-on with the change, not on a
          day
        - confirming sends the add-ons the preview named, for the server to check
        - a server that names no add-ons is sent none
        - refused because the add-ons moved meanwhile: nothing was changed, and the preview is asked
          again

<!-- END proof -->

### SC-CHG-025 — A plan change made at once and its contract are one

🔵 _(Superseded on 2026-12-24 by `SC-CHG-036`.)_ 💰 A plan change the tenant makes at once, and a
switch to a newer version of their plan made at once, end in the contract that records them, or
nothing changes. What that contract could refuse — the subscriber, the tax decided for them, a plan
not sold in the rhythm asked for, the catalogue's rate — is asked before anything is written, and
the change is refused with that reason. Where the contract still cannot be written, the subscription
is written back as it was — its plan, version, rhythm, status, period, billing day and the change it
had scheduled — and the change is refused, so nothing is charged or granted that no contract
records. Only where writing it back fails as well does the change stand without its contract, and
that is logged with the tenant's name. A change in a trial ends in no contract and is not held to
one; its contract is frozen when the trial converts.

_Source:_ #338

### SC-CHG-026 — A scheduled plan change takes effect with its contract, or stays due

🔵 _(Superseded on 2026-12-24 by `SC-CHG-037`.)_ 💰 A plan change scheduled for a later date — to
another plan, another rhythm or a newer version of the plan — is applied by the run that finds it
due together with the contract that records it, or not at all. What that contract could refuse — the
subscriber, the tax decided for them, a plan not sold in the rhythm, the catalogue's rate — is asked
before anything is written; where the contract still cannot be written, the subscription is written
back as it was read, with its change still scheduled. Either way the change stays due and every
later run tries it again, so the tenant is not charged the old plan's price under the new plan, nor
granted a plan its contract does not name. A change not made is written to the audit log as
`SCHEDULED_PLAN_CHANGE_FAILED`, with the code the contract refused it with or the fact that it could
not be written, once per change and reason until the server restarts rather than every quarter of an
hour; the log says it in every run. Only where writing the subscription back fails as well does the
change stand without its contract: the audit entry says so, and the journal charges no plan period
until a contract names the version bound (`SC-PRIC-105`).

_Source:_ #338

### SC-CHG-027 — An activation asks its contract first, and stands where only writing it fails

🟢 💰 An activation outside a trial — the plan chosen in onboarding — ends in a contract at the
version on sale it binds. What that contract could refuse — the subscriber, the tax decided for
them, a plan not sold in the rhythm, the catalogue's rate — is asked before anything is written, and
the activation is refused with that reason, with no plan set, no add-on booked and no code redeemed.
Where the contract still cannot be written afterwards, the activation stands and nothing is taken
back: the plan, the add-ons booked with it and a code redeemed are riskier to take back than the
contract is to write late, and the journal charges no plan period until it has written that contract
(`SC-PRIC-145`). A trial is asked nothing; its contract is frozen when it converts.

_Source:_ #338

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-activation-weighs-the-add-ons-beside-the-version-it-binds.test.js`
    - the contract of an activation that ends DMS
        - refused before anything is written: DMS runs on beside the old version
        - not written by the store: the activation stands, DMS has ended, and the account credits it
          with the contract it writes
- `packages/nest/tests/an-activation-whose-contract-failed-is-charged-from-its-first-day.test.js`
    - an activation whose contract the store failed to write
        - ${name}: ${isLate ? 'its contract written first' : 'on time'}
- `packages/nest/tests/onboarding-subscription.test.js`
    - atomic path: successful non-trial plan change freezes the subscription contract
    - an activation whose contract is refused before it is written writes nothing, with the
      contract’s reason
    - an activation whose contract the store fails to write after it stands, and nothing is taken
      back

<!-- END proof -->

### SC-CHG-032 — An activation does not set the plan again while an offer's agreement runs

🟢 💰 Otherwise a second click on "activate" in a tab opened before a checkout offer was concluded
would set the plan chosen in that tab at once, and write a contract from the catalogue over the one
the offer concluded: a tenant who concluded Business for a year could find themselves on Standard by
the month, under a contract the operator never sold. While an agreement concluded from a checkout
offer runs — the offer's contract, or a contract that replaced it successor by successor, as a
booking or a plan change writes one, in force at the moment of the activation or beginning after it
— the activation at onboarding is refused with `SUBSCRIPTION_CONCLUDED_FROM_OFFER`, naming the offer
and when the contract the agreement runs on took effect, and nothing is written. The plan route
still changes such a plan. Where it stops: a contract of the agreement that ends by its date, or is
terminated, rather than replaced ends the agreement, and a contract after it — even one beginning at
that very moment — begins a new one, which does not stop an activation; neither does a contract not
concluded from an offer (`SC-CHG-054`), nor anything in an installation that keeps no contracts.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-concluded-meanwhile-moves-what-a-write-stands-on.test.js`
    - an offer concluded while a write is decided, moving neither the subscription row nor a booking
        - an activation asked again once the page reads it: refused for the offer’s contract
- `packages/nest/tests/an-activation-is-written-under-the-lock.test.js`
    - an activation over a contract concluded from an offer
        - in force: refused, and nothing is written — no plan, no end of DMS, no contract at list
          prices
        - beginning when the trial ends: refused, and nothing is written
        - ending a millisecond after the activation: still in force, and refused
        - ended at the moment of the activation: it goes through, and ends DMS
    - an activation over an agreement concluded from an offer, through its successors
        - an add-on booked over the offer’s contract: the agreement runs on in the contract the
          booking wrote, and the activation is refused with nothing written
        - a booking and then a plan change over it, both at one moment: two successors, the first
          beginning and ending there, and the activation is refused
        - ${name}: the activation goes through
    - an activation and what another tab writes meanwhile
        - activated again once the page reads the offer concluded, it is refused for the offer’s
          contract

<!-- END proof -->

### SC-CHG-028 — A scheduled change takes effect when it was scheduled for, however late it is made

🔵 _(Superseded on 2026-12-25 by `SC-CHG-040`.)_ 💰 A change scheduled for a later moment takes effect
at that moment, however late the run that makes it comes: the window it opens begins there, in the
installation's time zone, and the contract it ends in begins with it, so no hours lie between the
old window and the new, and every date shown in advance stands. A change scheduled for ten to
midnight on 31 January in Berlin and made at two the next morning is billed on the 31st; its next
period begins at ten to midnight on 28 February. Two things stop it. Where a contract that began at
or after that moment is in force, the change takes effect when the run makes it: a contract cannot
begin before one that is already in force. And where the subscription's cancellation has landed
before the run comes, the change is not made at all.

_Source:_ #543

### SC-CHG-033 — A scheduled change is made where the usage adapter does not answer its version

🟢 💰 An installation whose subscription usage adapter was written before a scheduled change could
name a plan version goes on having its scheduled changes made: the run holds the version of a due
change against the subscription it reads only where that reading answers the version
(`pendingChangeVersionId`), and where it does not, makes the change on the version its query found.
Otherwise every change that names a version would be left unmade, run after run, with nothing
recorded: a tenant who scheduled Business for 1 December would stay on Standard, and the operator
would find no entry saying why. The plan, the rhythm and the moment are held against the reading
either way (`SC-BUN-118`). Where it stops: with such an adapter, a change the subscriber scheduled
anew onto another version of the same plan, for the same day and in the same rhythm, after the
run's query found it is made on the version found.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/prisma-adapters.test.js`
    - PrismaSubscriptionUsageAdapter
        - the version of a scheduled change › a schema without the column answers nothing, not "none
          scheduled"
        - the version of a scheduled change › a change that names no version answers null
        - the version of a scheduled change › a change that names a version answers it
- `packages/nest/tests/a-scheduled-change-is-made-under-the-lock.test.js`
    - a usage adapter that does not answer the version of a scheduled change
        - a change that names a version is made, on the version the run found
        - scheduled for another plan once the run found it is still not made as found
        - scheduled onto another version alone once the run found it is made on the version found

<!-- END proof -->

### SC-CHG-034 — The contract of a change is composed from what runs when it is written

🔵 _(Superseded on 2026-12-24 by `SC-CHG-038`.)_ 💰 Otherwise a contract could bring back an add-on
that ended a moment before, or name a plan the subscription is no longer on, and stand so in the
history an audit reads. The contract a change of plan, a booking, an end or a switch writes is
composed after the contract in force was read, and replaces it only while that contract is still as
read. Where another took its place in between — a change in another tab, an operator's refresh — the
contract in force is read and the new one composed again, from the plan version bound and the
add-ons running by then, and what was composed first is not written. Where the subscription is by
then on another plan than the one the change was asked to record, nothing is written, and the error
names both. Where the contract in force moved at both attempts, the change is refused with
`SUBSCRIPTION_CONTRACT_CHANGED`.

Where it stops: a contract an application hands over finished
(`SubscriptionContractService.replaceActiveContract`) cannot be composed again, and is refused with
the same code where the contract in force moved while it was being replaced. And a change that
commits between a composition and its write without having replaced the contract yet is not seen —
its own contract follows, and replaces this one.

_Source:_ #339

### SC-CHG-035 — A change of plan is refused where today's usage would not fit after it

🟢 Usage is held against what the tenant has once the change has taken effect: the plan version the
change binds, the add-ons still running on the day the change takes effect, each in the version it
runs on then, and the limits agreed specially — what the contract of the change and the bookings
beside it grant. So a customer on Standard with 25 GB who holds an add-on of 250 GB and uses 100 GB
moves to a larger plan with the same 25 GB, and is not told to delete files that fit. An add-on that
has ended by that day does not count: where the change waits for the end of the term and the add-on
ends with it, the change to another plan is refused if the rest would not hold the usage.

Who is refused is told which quota, how much of it is used and how much they would have, and reduces
usage first. A newer version of the own plan is held to the same numbers, but only for a quota it
lowers or drops: one it leaves as it is or raises is no reason to refuse it (`SC-SUB-021`). The
preview shows the same numbers, and names a feature as lost where neither the plan nor an add-on
still running grants it.

Where it stops: a change of rhythm takes nothing, and is never refused for usage, not even where
usage is above the limits today; the preview shows what an add-on ending by then leaves, without a
warning that the change takes it. An activation on the plan already booked is not measured either,
whichever version of it is on sale. An add-on that ends after the change is the case of any
cancellation, and refuses nothing today. A subscription that starts again after its end is measured
by the plan alone, because its add-ons ended with it (`SC-CANC-039`). And while a trial or a pilot
grants a plan of its own, a change to another plan is measured by the plan booked.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-counts-the-add-ons-that-run-on.test.js`
    - a change made now counts the add-ons that run on
        - storage within the plan and the add-on is no reason to refuse a larger plan
        - a feature the add-on goes on bringing is neither lost nor gained
        - with ${what}, ${limit} GB fit and one more is refused
        - unlimited in the plan or in an add-on holds any usage
        - an add-on that cannot run on the target is the one reason given
        - an add-on cancelled for later counts while it runs
        - a subscription cancelled for later still has its add-ons
        - an activation counts those running today, also one that ends by the term
        - where no add-ons are installed, the plan is what counts
    - a change that waits for the end of the term counts what runs then
        - an add-on cancelled for ${when} leaves ${limit} GB
        - of two add-ons, the one that ends before it is left out
        - ${what} due by then counts at that version, one due later does not
        - a quota only the add-on brought allows nothing once it has ended
    - a change of rhythm alone
        - leaves what the tenant has today, its add-ons included
        - shows what an add-on that ends by then leaves, and is neither refused nor blamed for it
        - is made where usage is above the limits of today already
        - an activation on the plan booked is not refused for usage either
        - nor where the version on sale, which it binds, allows less than is used
        - keeps what the version bound allows where the catalogue given as a file allows less
    - what was agreed beside the plan
        - special limits and features are counted, higher or lower than the plan’s
        - in ${what}, another plan is measured as booked, the plan granted passed over
        - in ${what}, a change of rhythm leaves the plan granted
        - a withdrawn feature the plan or an add-on holds is neither lost nor gained by a change
    - what the preview shows is what the tenant then has
        - ${change}, beside ${beside}
    - the plan route
        - makes a change whose usage the plan and the add-on hold, under a contract that grants both
        - refuses one whose usage they do not hold, and changes nothing
    - a version that takes something away
        - is scheduled where the plan and the add-on that runs on hold the usage
        - is refused one above what they hold, naming both together
        - is refused where the add-on ends with the term
        - is measured with the limits agreed specially
        - is not refused for a quota only an add-on that ends with the term brought
        - is refused for a quota it drops, also where the plan of the trial does not name it
        - with a quota ${what}, usage ${outcome}
    - starting again after the end
        - is measured by the plan alone: the add-ons ended with the subscription
- `packages/nest/tests/plan-change-preview.test.js`
    - preview returns UPGRADE STARTER→STANDARD with proration and feature diff
    - a preview with no add-on beside the change ends none, and leaves the whole charge to pay
    - preview returns DOWNGRADE STANDARD→STARTER with users blocker when usage too high
    - preview blocks ENTERPRISE as a self-service target
    - the self-service refusal names the plan and says what to do about it
    - ${code}: says what the change does to the data, and promises nothing beyond it
    - from ${from} to ${to}, where LEGACY is no longer marketed: ${changeType}
    - preview NOOP when plan and cycle are identical
    - preview returns CYCLE_CHANGE on MONTHLY→YEARLY at the same plan
    - limitsCheck renders the union of quota keys from limits, target plan and usage
    - a plan the operator publishes after the service was built
        - is found, ranked and priced by the plans as they stand now
        - a changed price is the one the proration charges
        - a retired plan is refused as not in the catalogue
    - a plan without a price for the rhythm asked for
        - is blocked, naming the plan and the rhythm, in words both languages can build
        - is not blocked in the rhythm it does carry a price for
        - a plan on request is blocked in either rhythm
        - a plan that is not marketed is left to the special contract that prices it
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

<!-- END proof -->

### SC-CHG-036 — A plan change made at once is written with its contract, or not at all

🔵 _(Superseded on 2026-12-28 by `SC-CHG-048`.)_ 💰 Otherwise a tenant could run on one plan and pay
for another: Business, under a contract that still says Standard at 49. A plan change the tenant
makes at once, and a switch to a newer version of their plan taken at once, are written in one step
with the ends of the add-ons the plan includes and with the contract that records them. All of it
stands, or none of it does, and nothing has to be undone.

The contract is composed before anything is written. What it could refuse — the subscriber, the tax
decided for them, a plan not sold in the rhythm asked for, the catalogue's rate, an add-on that is
not sold beside the new plan — refuses the change with that reason. Where a store fails while the
change is written, or as it is committed, the tenant is refused with
`PLAN_CHANGE_CONTRACT_NOT_WRITTEN` and can try again. So they are where the version the change names
cannot be read, rather than moved to the version on sale at a price nobody quoted them; and where
the store left the subscription on another version than the contract names, for the account would
then charge nothing for the plan. Where what the contract was composed from moved before it was
written — another contract came into force, another tax rate was decided, a promo code
was redeemed or taken back —, the change is refused with `SUBSCRIPTION_CHANGED`, and the page shows
it anew.

A change in a trial ends in no contract and is not held to one; its contract is frozen when the
trial converts.

Where it stops: a promo code redeemed after the change looked for one the last time, in the moment
before it is committed, is not named by its contract. A commit the database made and whose
confirmation was lost on the way is answered as not written, although it stands; the subscription
read again shows it. An activation and the early switch to a retirement's replacement write their
contract after the change (`SC-CHG-027`, `SC-SUB-032`).

_Source:_ #339 (decided 2026-12-24)

### SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due

🟢 💰 A plan change scheduled for a later date — to another plan, another rhythm or a newer version
of the plan — is made by the run that finds it due in one step with the ends of the add-ons it
includes and with the contract that records it, or not at all. So the tenant is neither charged the
old plan's price under the new plan nor granted a plan its contract does not name.

What that contract could refuse is asked before anything is written, as for a change made at once
(`SC-CHG-048`). Where it refuses, where the version the change names cannot be read or the store
bound another, or where a store fails while the change is written or as it is committed, nothing of
the change stands: it stays due, and every later run tries it again. Where
what the contract was composed from moved before it was written, the run decides the change again
from what holds by then, at most `BOOKING_ATTEMPTS` times, and leaves it due after that.

A change not made is written to the audit log as `SCHEDULED_PLAN_CHANGE_FAILED` with the reason: the
code the contract refused it with, `subscription-moved`, or which store failed —
`add-ons-not-ended`, `contract-not-written` or `failed` — and what it said. That is written once per
change and reason until the server restarts, rather than every quarter of an hour; the log says it
in every run. `SC-CHG-043` adds the reason `query-disagrees`. `SC-CHG-052` adds the reason
`retirement-move-not-made`.

Where it stops: a promo code redeemed in the moment before the change is committed is not named by
its contract, and a commit whose confirmation was lost is written to the audit log as not made,
although it stands and no later run finds it due.

_Source:_ #339 (decided 2026-12-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-and-its-contract-are-written-on-one-transaction.test.js`
    - where a store fails, nothing of a change stands
        - ${name}, failing at the ${place}: due, recorded as '${REASONS[place]}', and made by the
          next run
    - what another request writes between the decision and the lock
        - the run, ${what}: decided again in the same run, and made
    - Storage booked while the run makes a scheduled change
        - ${name}: made in the same run, each month at the new plan and Storage
    - what the subscriber agreed to when they scheduled a change
        - is in the contract the run writes, ${what}
        - is still theirs to agree to where the run failed and the next one makes it
- `packages/nest/tests/a-change-binds-the-version-its-contract-names.test.js`
    - the version a change names cannot be read
        - the run: STANDARD promised at 49 is not made at the 52 on sale
    - the store binds another version than the contract of the change names
        - the run, the version on sale in place of the one promised: due, with nothing written
    - a month nobody charged yet, before a change into a year while a discount runs
        - the run takes 28 off the 490 of the year: 462
    - what the run tells the store and the operator of a scheduled change
        - names ${name}
        - a contract refused only once the charges are recorded: due, with its code
        - a store that fails at the ${place}: the entry names the subscription and the plan it stays
          on
- `packages/nest/tests/a-change-not-made-is-shown.test.js`
    - what the runs write is what the page reads
        - refused for one add-on and, once that is put right, for the next: both are recorded, each
          once
- `packages/nest/tests/a-scheduled-change-comes-due-with-its-contract.test.js`
    - a scheduled change whose contract is written
        - is applied, and its contract records what was agreed when it was scheduled
        - is composed whole first: the plan, the version quoted, the rhythm, from the moment it was
          scheduled for
    - from when the contract of a change prices
        - one that has to begin later says on its plan line that it prices from the date, whatever
          the freeze port says
        - one that begins on the date is written as the port composed it
    - a scheduled change whose subscription cannot be read
        - ${what}: nothing is written, it stays due, and is audited once in the runs that find it so
    - a scheduled change that cannot be decided
        - ${what}: it stays due, and is audited once in the runs that find it so
        - ${what}: it stays due, and is audited once in the runs that find it so
    - a change the query describes otherwise than its subscription schedules it
        - a query that ${what}: it stays due, and is audited once with both readings
        - a store that failed the night before hides none of it: each is audited for its own cause
        - of three tenants: each is audited, and the query is asked once more for all of them
        - the tenant schedules anew ${when}: nothing is recorded, and the next run makes that one
        - a query that leaves out only when it ends: the change is made, and its contract ends with
          the subscription
        - ${what}: no account waits, and nothing is recorded
    - a scheduled change whose contract is refused before it is written
        - is not written, stays due, and is audited with the contract’s reason
        - is tried again by every run, and audited once
        - is audited anew where the next run refuses it for another reason
        - is audited on its own where the plan and version are scheduled again for another day
        - is audited on its own where the plan and version are scheduled again in another rhythm
        - is audited again by the next run where the audit entry could not be written
        - holds no other tenant back
    - a scheduled change whose contract cannot be written with it
        - rolls back, stays due, and is audited as not written with what the store said
        - is refused with the contract’s own reason where it refused as it was written
    - a scheduled change whose contract was composed from what moved since
        - is decided again in the same run, and made
        - is made at the third decision, the last of a run
        - stays due where it moved before each of three, and is audited as moved
    - a scheduled change the run finds no subscription for
        - writes nothing where contracts are frozen, since what they agreed to is not known
    - the audit entry of a scheduled change not made
        - is declared, so the audit page can name it
- `packages/nest/tests/no-change-swallows-its-contract.test.js`
    - a freeze whose failure is only logged
        - is found where it is
        - is the one inside the helper that names the journal as what heals it

<!-- END proof -->

### SC-CHG-038 — A contract is composed from what runs when it is written, or not written

🔵 _(Superseded on 2026-12-28 by `SC-CHG-050`.)_ 💰 Otherwise a contract could bring back an add-on
that ended a moment before, or name a plan the subscription is no longer on, and stand so in the
history an audit reads. A contract replaces the one in force only while that is as it was read when
the new one was composed.

The contract an activation, a booking, an end or the early switch to a replacement writes follows
the change it records. Where another took the place of the contract in force in between — a change
in another tab, an operator's refresh — the contract in force is read and the new one composed
again, from the plan version bound and the add-ons running by then, and what was composed first is
not written. Where the subscription is by then on another plan than the one the change was asked to
record, nothing is written, and the error names both. Where the contract in force moved at both
attempts, the contract is refused with `SUBSCRIPTION_CONTRACT_CHANGED`.

The contract of a plan change is not composed again on its own, since it is written with the change:
where the contract in force moved, neither is written (`SC-CHG-036`, `SC-CHG-037`).

Where it stops: a contract an application hands over finished
(`SubscriptionContractService.replaceActiveContract`) cannot be composed again, and is refused with
the same code where the contract in force moved while it was being replaced. And a booking or an end
that commits between a composition and its write without having replaced the contract yet is not
seen — its own contract follows, and replaces this one. An add-on whose end falls between the two is
still named: it ran as the contract begins, and is charged up to its end and no further.

_Source:_ #339

### SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited

🔵 _(Superseded on 2026-12-28 by `SC-CHG-054`.)_ 💰 A tenant who moves to a plan that already includes
an add-on they pay for does not pay for it twice, and need not cancel it first. Where a plan change
made now — the tenant's change, or the plan chosen at onboarding — moves the subscription onto
another plan, every add-on running beside it, cancelled for later or not, that the new plan holds
whole together with the add-ons that stay ends at that moment, whatever its minimum term, also one
that was held twice before. Where two add-ons are held whole only each with the other, the dearer
per month ends and the other stays, the older ending where they cost the same, so no feature is
lost. What is left of the period charged for an ended add-on is set off, as a line of its own, on
the invoice of the change, or on one of its own where that period was charged in another currency:
Standard at 49 to Business at 99 on day 15 of 30, with DMS at 15 a month running, costs 25.00 less
7.50 for DMS, so 17.50. A rest greater than what the change costs becomes a credit the operator pays
out (`SC-PRIC-083`). The contract the change writes names each add-on it ended, and the preview
names each with what it credits, what is left to pay and what goes to the account.

An add-on runs on where it brings a feature the plan lacks, or a quota — then the preview says that
the plan already includes its features. A change that keeps the plan — of rhythm, or an onboarding
onto the plan the subscription is on — ends nothing, and neither does a change that is refused
(`SC-CHG-024`).

Where the contract of the change cannot be written, nothing of the change is: the plan is as it was,
and the add-ons run on (`SC-CHG-036`). The plan chosen at onboarding stands where only writing its
contract fails (`SC-CHG-027`). Where an add-on's cancellation moved between the preview and the
change, nothing changes, and the tenant's plan change wizard asks for the preview again. Where the
booking store cannot end an add-on cancelled for later early, it runs to its day, and the preview
names that day, paid for twice until then. Nothing is credited where nothing was charged, as in a
trial, or where the installation keeps no account of charges.

_Source:_ #539 (decided 2026-12-24)

### SC-CHG-054 — An add-on a change or an activation includes ends with it, its rest credited

🟢 💰 A tenant whose plan comes to include an add-on they pay for does not pay for it twice, and need
not cancel it first. Where a plan change made now moves the subscription onto another plan, or an
activation at onboarding binds another plan or another version of its plan, every add-on running
beside it, cancelled for later or not, that the version bound holds whole together with the add-ons
that stay ends at that moment, whatever its minimum term, also one that was held twice before. Where
two add-ons are held whole only each with the other, the dearer per month ends and the other stays,
the older ending where they cost the same, so no feature is lost. What is left of the period charged
for an ended add-on is set off, as a line of its own, on the invoice of the change, or on one of its
own where that period was charged in another currency, or where the add-on ends as of a retirement's
date that nobody made the move on, and not with the change (`SC-PRIC-156`): Standard at 49 to
Business at 99 on day 15 of 30, with DMS at 15 a month running, costs 25.00 less 7.50 for DMS, so
17.50. A rest greater than what the change costs becomes a credit the operator pays out
(`SC-PRIC-083`). The contract the change writes names each add-on it ended, and the preview of a
plan change names each with what it credits, what is left to pay and what goes to the account.

An activation binds the version on sale, also of the plan the subscription is on, and weighs the
add-ons beside that version: Standard at 49 with DMS at 15, activated again on 20 December while a
version at 52 that includes DMS is on sale, costs 52 a month from then on, not 67, and 5.81 is
credited for the 12 of 31 days left of DMS. Where another version goes on sale before the activation
is written, it is refused as changed and nothing is written, so no add-on ends beside a version that
lacks it. It ends nothing only where the subscription is on the version on sale already, no change
to another version is scheduled, and nothing is left over that a store could not end before
(`SC-SUB-061`). Such a change is taken off by the activation and made by nobody, so the add-ons it
would have weighed are weighed beside the version the activation binds (`SC-SUB-061`). Where nothing
reads plan versions, an activation of the plan the subscription is on binds no other version.

An add-on runs on where it brings a feature the plan lacks, or a quota — then the preview says that
the plan already includes its features. A change of rhythm keeps the version and ends nothing; an
add-on that a retirement's move had left to a change of plan it takes the place of is weighed all
the same (`SC-SUB-061`). A change or an activation that is refused ends nothing (`SC-CHG-024`).

Where the contract of the change cannot be written, nothing of the change is: the plan is as it was,
and the add-ons run on (`SC-CHG-048`). An activation asks its contract first, and refused, it ends
nothing; where only writing the contract fails, the activation stands with the ends it made
(`SC-CHG-027`). Where an add-on's cancellation moved between the preview and the change, nothing
changes, and the tenant's plan change wizard asks for the preview again. Where the booking store
cannot end an add-on cancelled for later early, it runs to its day, and the preview names that day,
paid for twice until then. Nothing is credited where nothing was charged, as in a trial, or where
the installation keeps no account of charges.

_Source:_ #539 (decided 2026-12-24), #339 (decided 2026-12-28)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-change-ends-the-add-ons-it-includes.test.js`
    - a change of plan ends the add-ons the new plan holds whole
        - an add-on the new plan holds whole ends, named against the plan
        - nothing ends where nothing runs
        - an add-on held twice already before the change ends with it as well
        - both end where the new plan holds each whole (Example M)
        - a change of rhythm alone, which keeps the version, ends nothing
        - of two that hold each other with the plan, the dearer ends and the other stays (Example N)
        - where two cost the same per month, the older ends first
        - a yearly price weighs as twelve months: 180 a year against 15 a month is a tie the older
          wins
        - the same price and the same start: the booking id decides, whatever order they are read in
        - an add-on held in part stays, and so does one with no features at all
        - an add-on that adds to a quota stays, even where its features are held whole
        - the version a booking runs on by then is the one weighed
        - an add-on cancelled for later holds nothing for another: the one it would complete the
          plan for stays, so no feature is lost
        - the same pair with neither cancelled: the dearer ends, held by the plan and the other
        - an add-on cancelled for later ends like any other where the new plan holds it whole
        - two cancelled for later that hold each other with the plan both run to their day
        - an add-on holds for another only what it keeps: one that gives DMS up later does not end
          DMS
        - whether one that gives a feature up later is itself held is asked of every feature it
          brings now
    - a change of plan keeps an add-on for its quota, though the new plan holds its features
        - an add-on whose features the new plan holds whole stays for its quota, named against the
          plan
        - one that brings no feature, and one the new plan holds only in part, are not named
        - one whose quota adds nothing ends rather than stays, and is not named
        - a change of rhythm alone, which keeps the version, names none
        - what holds it is the plan and the add-ons that stay, never one that ends
        - an add-on cancelled for later is not what holds the features of one kept for its quota
        - an add-on that gives a feature up later is not what holds it for one kept for its quota
- `packages/nest/tests/a-covered-add-on-is-credited-its-rest.test.js`
    - an add-on a change ends is credited its rest on the invoice of the change
        - day 15 of 30: 7.50 of DMS is set off against the 25.00 the upgrade costs (Example A)
        - two add-ons are credited one entry each, on the one invoice (Example B)
        - a monthly add-on beside a yearly plan is credited the rest of its month
        - a yearly add-on is credited its rest by the day, and a rest above the change is a credit
          (Example F)
        - a short first period is credited its rest as a share of what it was charged
        - a price held for the add-on is credited at what was charged: (18 − 3) × 15/30 (Example K)
        - an add-on reduced by a withdrawal is credited its rest net, and the reduction is taken
          back beside it
    - where the rest of an add-on a change ended is credited, at the edges
        - ended as its period begins, a period already charged is credited whole
        - ended on its last day, one day is credited
        - ended as its period ends, with nothing charged from then, nothing is credited
        - a half cent of rest is rounded away from zero: 15.01 × 15/30 = 7.505 → 7.51
        - the rest never credits more than the period still costs once its reduction is taken back
        - a rest equal to what the change costs makes an invoice of nothing, which is issued
          (Example D)
        - a rest a cent above what the change costs makes an invoice of −0.01
        - in another currency than the period was charged in, it is credited under the contract that
          charged it
    - what is not credited, and is credited once
        - nothing charged — a trial without a contract — nothing credited
        - an end recorded and taken back — the booking runs on — is not credited
        - a contract line for an end nothing recorded credits nothing
        - derived again, the credit is not written a second time
    - an end no contract names yet
        - is written into a contract by the journal and credited there, booked when it ended
        - is not written again where a contract from the end on does not name it
        - is not written where the end was taken back
    - what ending would credit, before anything ends
        - is what the end credits: one add-on, several, and the subscription
        - a period already charged that starts at the end is credited whole
- `packages/nest/tests/a-plan-change-ends-the-add-on-it-includes.test.js`
    - the preview of a plan change made now names the add-ons it ends, and what each credits
        - day 15 of 30: DMS ends with 7.50 credited, and 17.50 of the 25.00 is left to pay (Example
          A)
        - two add-ons end, each with its own credit, and the rest is set off once (Example B)
        - a credit above what the change costs leaves nothing to pay, and the rest is credited
          (Example C)
        - an add-on held twice before the change ends with it too (Example M)
        - of two that hold each other with the plan, the dearer ends and the other stays (Example N)
        - where the other of the two is cancelled for later, it holds nothing: the dearer stays, and
          the cancelled one ends
        - one cancelled for later ends now where the store can bring it forward
        - one held by a minimum term still ends with the change
        - on its last day, one day is credited
    - what a plan change made now leaves running
        - an activation on the plan it is on already keeps its version, and ends nothing held twice
        - a downgrade, which waits for the end of the term, ends nothing
        - an add-on the plan includes only in part stays, with no hint
        - an add-on that gives the calendar up later holds nothing of it: Calendar, which the plan
          and it would hold, stays
        - one that keeps the calendar on the version it switches to holds it: Calendar ends with the
          change
        - an add-on that adds to a quota stays; where the plan includes its features, the preview
          says so
        - an add-on the target cannot carry refuses the change, and nothing ends
        - one cancelled for later that the store cannot bring forward runs on, paid twice to its
          last day (Example P)
        - in a trial, DMS ends and nothing is credited
        - without the journal, DMS ends and nothing is credited
        - without the booking module, no add-on is read and nothing ends
    - the route ends the add-ons the plan includes at the moment it changes it
        - refuses a change its preview blocks, with the blockers of the preview, and ends nothing
        - DMS ends, its end is recorded, the contract names it, and its rest is set off on one
          invoice (Example A)
        - into a longer rhythm, the window, the contract and the end are one moment, on one invoice
          (Example E)
        - one cancelled for later is ended now, and credited
        - one the store cannot bring forward runs on beside the plan, and nothing is credited
          (Example P)
        - where the contract cannot be written, neither the plan nor the end of DMS is, and nothing
          is credited
        - a booking whose cancellation moved meanwhile ends nothing: nothing of the change is
          written, and the caller is told to look again
        - a booking another request cancelled first ends nothing: nothing of the change is written,
          and the caller is told to look again
        - a booking another request removed ends nothing: nothing of the change is written, and the
          caller is told to look again
        - where the store fails on the second add-on, the first stays uncancelled, nothing of the
          change is written, and the request is refused with a code
        - where the store fails on the second add-on, the first keeps its cancellation for later,
          and nothing of the change is written
        - where one booking moved and the store fails on the next, the request is refused as not
          written, not as a change to look at again
        - where the second add-on moved as it is ended, the first is not ended either, and nothing
          is recorded
        - where the store fails on the second add-on, the first is not ended either, and nothing is
          recorded
        - where the ends cannot be recorded, nothing ends, nothing of the change is written, and the
          request is refused with a code
        - where the bookings cannot be read, nothing ends, nothing of the change is written, and the
          request is refused with a code
        - on a subscription cancelled to the end of the term, DMS ends and is credited, and the
          contract ends with it
        - in a trial, DMS ends, nothing is recorded, and no contract is written
    - an activation ends the add-ons its plan includes
        - outside a trial, DMS ends with the activation, its end is recorded and credited
        - in a trial, DMS ends with nothing recorded
        - where the store fails on the second add-on, nothing of the activation stands: no plan, no
          end, no record, no contract, and the request fails with that error
        - where one of two add-ons moved as it is ended, the other ends and is recorded, and the one
          that moved runs on with no record
        - a booking another request cancelled first runs on, and the activation names it
- `packages/nest/tests/an-activation-weighs-the-add-ons-beside-the-version-it-binds.test.js`
    - an activation of the plan a tenant is on, at a newer version
        - that includes DMS ends it, credits 5.81, and a month costs 52 instead of 67
        - that does not include DMS leaves it running, and a month costs 67
        - asks for it by the price, the quotas and the ends of the version it binds
        - ends the dearer of two it includes only with each other, and the other stays
        - leaves an add-on with a quota running, though it includes its features
        - ends DMS, cancelled for 1 January, ${what}
        - credits the month of DMS alike from ${from} to ${to}
        - ends DMS in a trial, where nothing was charged and nothing is credited or recorded
        - ends DMS and credits nothing where the installation keeps no account
        - ends DMS once where it is asked for again a day later
    - an activation at the version the tenant is on already, which includes DMS
        - ends nothing, and a month goes on costing 67
        - ${endsDms ? 'ends DMS' : 'ends nothing'} where it takes a change ${what} off
    - a version put on sale while an activation is decided
        - ${what}${when}: refused as changed, nothing written, and made at the next click
        - is no matter to a store that binds no version
    - the contract of an activation that ends DMS
        - refused before anything is written: DMS runs on beside the old version
        - not written by the store: the activation stands, DMS has ended, and the account credits it
          with the contract it writes
- `packages/nest/tests/an-add-on-is-weighed-by-the-names-of-today.test.js`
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
- `packages/nest/tests/plan-change-preview.test.js`
    - a subscriber on an older version of the plan
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          priced from that version, with its quotas and features, and named by it
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          at the version they are bound to where that is on sale
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          as no change only where they are on that version already
        - is quoted an activation of the plan they are on at the version on sale, which it binds ›
          by the year, which that version is sold in or not: ${what}
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - a change says which add-ons it ends and what it credits for them
        - one add-on (Example A): what it is credited, and what is left to pay today
        - an add-on that ended on the date of a retirement nobody made: since when, once
        - two add-ons (Example B): one sentence each, one amount left to pay
        - a credit above what the change costs (Example C): nothing to pay, the rest to the account
        - in a trial (Example I): the add-on ends, nothing is credited and no sum is shown
        - cancelled for later in a store that cannot end it sooner (Example P): its last day, paid
          twice
        - an add-on kept for its quota is a hint among the others, in the reader’s language
        - in German, in the formal address, with the amount as the application writes it
        - where nothing ends, the preview and the price overview are as they were
    - the confirmation says once what tax the change is charged at
        - the rate, and the gross due today, beneath the amounts
        - in German, a reverse charge: who owes the tax, and no gross
        - from a server that states no tax: the amounts are net, and nothing more
    - what the add-on lines read, from the amounts the server named
        - a credit exactly as large as the change (Example D): 0.00 to pay, nothing to the account
        - one add-on with a credit and one without: each line says its own
        - the last day reaches the application’s formatter as the day the server named
        - the amount and the last day are what the reader’s eye lands on

<!-- END proof -->

### SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs

🟢 💰 Its price, its periods, the billing day and the end of the add-ons it includes all count from
the moment a change was scheduled for, in the installation's time zone, however late it is made, so
every date and amount shown in advance stands. A change scheduled for ten to midnight on 31 January
in Berlin and made at two the next morning is billed on the 31st; its next period begins at ten to
midnight on 28 February. One made more than a period late leaves the subscription in the period that
runs by then, on the same billing day, and committed to the end of that period: made on 10 March, it
runs from 28 February to 31 March. So a tenant who cancels next, with no notice owed, leaves at the
end of the period they are in.

The contract that records the change begins at that moment as well, except where another contract
began at it or since, by an add-on booked or cancelled, or a retirement's move made, in the
meantime: nothing is written over what was agreed. It then begins as the change is made, or, made
once the subscription has ended, just after that contract did, and names on its plan line the day
its price holds from, which the operator reads on the contract and the tenant in its confirmation.

Where the contract in force on that date runs out before the change is made, while the subscription
runs on, the tenant pays what they would had the change been made on the date and its contract run
out on the same day: time under no contract after that is not charged (`SC-PRIC-055`). With a change
to 99 from 1 December, a contract that ran out on 10 December and the next one from 5 February,
December costs 99 and January nothing. Made while no contract follows, the change writes one that
ended on 10 December as well. Where the tenant was under no contract on the date itself, the change
begins one there, and is charged from that date on.

Where it stops: a change its subscription's cancellation settles is not made (`SC-CANC-043`). What
the tenant may use is what the contract in force grants, so it changes as the change is made, not on
the date before. The confirmation names the day the price holds from, not a time without a contract
after it. And an end written on the contract in advance is not carried into the one of a change, or
of a retirement's move, made before that end: that contract runs on, and is charged. Made after it,
the time without a contract is not.

_Source:_ #543 · #339 (decided 2026-12-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-contract-reads-as-it-was-frozen.test.js`
    - the lines of a contract
        - the day the price of a plan holds from › ${when} the contract began: ${expected ? 'named
          on its plan line alone' : 'not named'}
        - the day the price of a plan holds from › is not named where the line names none, or
          nothing that is a date
- `packages/invoice-zugferd/tests/renders-a-contract-confirmation.test.js`
    - a contract’s confirmation
        - says from when the plan’s price holds where that is before the contract begins, and only
          there
- `packages/nest/tests/a-contract-that-ends-after-the-date-costs-the-same-late.test.js`
    - a step made late, whose tenant lost their contract after its date
        - ${due}, whose contract ${gap}: made ${made}
        - an add-on ${what} costs ${december} for December: ${due}
        - two gaps after the date, the month between the contracts alone is free: ${due}
        - its confirmation names 1 December, the day the price holds from: ${due}
        - a change that took effect in a gap charges that one, and none after the next contract:
          made ${made}
    - in Berlin, where January begins an hour before it does in UTC
        - a contract that ends ${ends} leaves January at ${january}: ${due}, made ${made}
    - a change they scheduled, made while no contract follows
        - writes one that ends where theirs did, and charges December alone
        - writes one that runs on where theirs had ended by the date: ${lost}
        - beside a contract begun after the date, it begins after that one and ends with it
        - and so once the subscription has ended, at whose end it does not begin again
- `packages/nest/tests/a-late-change-leaves-the-period-that-is-running.test.js`
    - the period a change made late leaves the subscription in
        - ${when}, and each month since the date is charged once
- `packages/nest/tests/a-late-move-charges-no-time-without-a-contract.test.js`
    - a change they scheduled themselves was agreed to, and counts from its date
        - December costs 102 without a contract too: made ${when}
- `packages/nest/tests/a-late-step-leaves-each-discount-in-its-agreement.test.js`
    - a code redeemed around the date of a change they scheduled
        - redeemed after it, ${when}, it runs with the contract from ${day}: made ${made}
        - redeemed after it, beside a code of the contract that ended: made ${made}
        - redeemed before the date, it ends with the contract of 10 December: made ${made}
        - redeemed after it in the agreement that ended with the subscription, it counts from the
          date
        - redeemed before the date, and first recorded by the next contract, it runs with that one
- `packages/nest/tests/a-scheduled-change-beside-a-contract-written-while-it-was-due.test.js`
    - a scheduled change and the contract in force when it was scheduled for
        - a contract in force since long before: the change takes effect at the moment it was
          scheduled for
        - no contract at all: the change takes effect at the moment it was scheduled for, with its
          contract
        - a contract that had ended before that moment: the change takes effect at it, with its
          contract
    - a scheduled change and a contract that began at or after the moment it was scheduled for
        - ${what}: the change takes effect at the moment it was scheduled for, its contract when the
          run writes it, and is made once
        - the first contract, concluded ahead to begin at that very moment: the change takes effect
          at it all the same, its contract when the run writes it
        - the contract the change was scheduled under is in force at no moment once it was
          superseded
- `packages/nest/tests/a-scheduled-change-comes-due-with-its-contract.test.js`
    - from when the contract of a change prices
        - one that has to begin later says on its plan line that it prices from the date, whatever
          the freeze port says
        - one that begins on the date is written as the port composed it
- `packages/nest/tests/a-scheduled-change-takes-effect-when-it-was-scheduled-for.test.js`
    - a scheduled change, whenever the run comes
        - opens its window and its contract at the moment it was scheduled for — run ${when}
        - more than a period later, leaves the row in the period that runs, counted from that moment
          as its contract is
        - keeps the time of day it was scheduled for when the clocks change before the run
        - in an installation that names no zone, opens it in UTC at that moment
        - opens it in the installation’s zone, whatever zone the window it ends recorded
        - counts the window it opens in the rhythm it lands in — ${from} to ${to}
        - is made once: the next run finds nothing due and writes nothing
    - a scheduled change whose contract cannot be written
        - leaves the subscription as it was read, and the next run opens the same window
    - a scheduled change and a contract written after the moment it was scheduled for
        - opens its window at the moment it was scheduled for, and its contract begins when the run
          makes it
        - but where no contract is in force at all, it takes effect at the moment it was scheduled
          for
    - what the tenant was shown before a scheduled change
        - a cancellation after the notice deadline lands where the new window ends
        - a retirement takes effect at a term end of the new window
        - an add-on billed with the plan ends its periods on the new window’s boundaries
- `packages/nest/tests/the-account-waits-for-a-change-that-is-due.test.js`
    - the moment a run finds a change due
        - ${when}: ${applied} made, with the window and the contract from the date
    - how long a change commits the subscription
        - a scheduled change commits it to the end of the window it opens, however late it is made
- `packages/ui-vue/tests/component/subscriber-record-shows-the-contracts.test.ts`
    - the subscriber's record shows its contracts
        - names the day the plan’s price holds from on its line, in the installation’s zone, and on
          no other

<!-- END proof -->

### SC-CHG-041 — A tenant who acts while a change is due acts on the plan it changes to

🔵 _(Superseded on 2026-12-25 by `SC-CHG-042`.)_ 💰 Whoever cancels, changes plan or comes back does
so on the subscription they were told they have. Where a scheduled change is due and not made, it is
made first: before a change of plan the tenant asks for, before they cancel, before they end the
subscription or an add-on at once under a withdrawal (`SC-PRIC-075`), and before they come back
after an end, on their own or through a checkout offer. Where that moved what the page showed,
nothing of what was asked for is done, and the tenant is asked again with what now holds. An offer
is concluded all the same: it states its own price, and what was owed before it is charged at the
price of the change.

The same holds for a version of the plan or of an add-on that was retired and whose date has come:
a tenant who changes the plan, or takes a version offered to them, is moved to the replacement
first, whose contract prices the period from that date (`SC-PRIC-062`, `SC-BUN-050`).

A change or a move that cannot be made holds nobody up. What the tenant asked for is decided on the
subscription as it stands, and the change stays due unless what was asked for settles or replaces
it. Where it is replaced or settled, or the tenant comes back after the end, the periods that waited
for it are charged at the price of the plan that ran.

Where it stops:

- Only a change the application names as due (`pendingPlanQueryPort`) is made, and none in a trial.
- A cancellation that takes effect by the date of the change is decided first, and the change is not
  made (`SC-CANC-043`).
- An offer concluded on a transaction of the application's own makes no change first, since that
  transaction may hold the subscription the change would write. What the account waited to charge is
  then not charged, and the log says so.
- Where the move to a plan version's replacement cannot be made before the tenant leaves the version
  or their subscription ends, the period from that date is not charged.

_Source:_ #339 (decided 2026-12-25)

### SC-CHG-042 — While a change is due, acting and cancelling go by the plan it changes to

🔵 _(Superseded on 2026-12-28 by `SC-CHG-051`.)_ 💰 Whoever cancels, changes plan or comes back does
so on the subscription they were told they have. Where a scheduled change is due and not made, it is
made first: before a change of plan the tenant asks for, before they cancel, before they end the
subscription or an add-on at once under a withdrawal (`SC-PRIC-075`), and before they come back
after an end, on their own or through a checkout offer. Where that moved what the page showed,
nothing of what was asked for is done, and the tenant is asked again with what now holds. An offer
is concluded all the same: it states its own price, and what was owed before it is charged at the
price of the change.

A cancellation is shown and decided from the date of the change, whether it is made by then or not:
in the period of the new plan that runs, and with the notice agreed for it. Cancelled on 10
December, a subscription that moved from the year to the month on the 1st ends on 1 January, and one
that moved from the month to the year ends on 1 December of the next year.

The same holds for a version of the plan or of an add-on that was retired and whose date has come: a
tenant who changes the plan, or takes a version offered to them, is moved to the replacement first,
whose contract prices the period from that date (`SC-PRIC-062`, `SC-BUN-050`).

A change or a move that cannot be made holds nobody up. Whatever else the tenant asked for is
decided on the subscription as it stands, and the change stays due unless what was asked for settles
or replaces it. Where it is replaced or settled, or the tenant comes back after the end, the periods
that waited for it are charged at the price of the plan that ran.

Where it stops:

- Only a change the application names as due (`pendingPlanQueryPort`) is made, and none in a trial.
  An installation without that query makes none, and a cancellation there is decided as the
  subscription stands.
- A cancellation that takes effect by the date of the change is decided first, and the change is not
  made (`SC-CANC-043`).
- An offer concluded on a transaction of the application's own makes no change first, since that
  transaction may hold the subscription the change would write. What the account waited to charge is
  then not charged, and the log says so.
- Where the move to a plan version's replacement cannot be made before the tenant leaves the version
  or their subscription ends, the period from that date is not charged.

_Source:_ #339 (decided 2026-12-25)

### SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to

🟢 💰 Whoever cancels, changes plan or comes back does so on the subscription they were told they
have. Where a scheduled change is due and not made, it is made first: before a change of plan the
tenant asks for or an activation at onboarding, before they cancel, before they end the subscription
or an add-on at once under a withdrawal (`SC-PRIC-075`), before they book an add-on, and before they
come back after an end, on their own or through a checkout offer. Where that moved what the page
showed, nothing of what was asked for is done, and the tenant is asked again with what now holds. An
offer is concluded all the same: it states its own price, and what was owed before it is charged at
the price of the change.

A cancellation is shown and decided from the date of the change, whether it is made by then or not:
in the period of the new plan that runs, and with the notice agreed for it. Cancelled on 10
December, a subscription that moved from the year to the month on the 1st ends on 1 January, and one
that moved from the month to the year ends on 1 December of the next year.

The same holds for a version of the plan or of an add-on that was retired and whose date has come: a
tenant who changes or activates a plan, books an add-on, or takes a version offered to them, is
moved to the replacement first, whose contract prices the period from that date (`SC-PRIC-156`,
`SC-BUN-109`) — after a change that was due before that date (`SC-CHG-052`), and in the order of the
dates of the plan and the add-ons (`SC-CHG-055`). So is a tenant on a retired version of the plan
who ends the subscription at once or comes back after its end, on their own or through a checkout
offer. At 49 a month, replaced by 52 from 1 January and back after an end on 1 February, they pay 52
for January, whether or not a run came. So is one whose cancellation has landed as it is declared
(`SC-CANC-045`): at 49, replaced by 52 from 1 December and cancelled an hour after a month that
ended on 1 January, they pay 52 for December.

One change is not passed over: a tenant is not held to a year that is over, or to a price they had
given up, because the platform failed. Where it tried the change they scheduled and could not make
it, another plan they choose, or a return after the end, on their own or through a checkout offer,
is refused with the reason, nothing is changed or charged, and they can try again. At 490 a year,
with the month at 49 chosen from 1 December and the plan at 99 chosen on the 10th, they pay 84.48
for December and not another year. A store that fails as the platform asks what is due counts as
such a failure. So does the move of a retirement due on an earlier day, where the change waits for
it (`SC-CHG-052`) and the platform tried it and could not make it: they are refused with the reason
of the move. With that year replaced by one at 520, and the month by one at 52, from 30 November,
they pay 85.35 for December and not 520 for another year. They can still cancel or end the
subscription; another plan, or a return, waits until the cause is removed, however long that takes.
The page of another plan or of a return names that reason before they confirm, and looking writes
nothing. That a store will fail it cannot foresee: the confirmation says it then.

Any other change, or a move without such a change after it, that cannot be made holds nobody up.
Whatever else the tenant asked for is decided on the subscription as it stands, and the change stays
due unless what was asked for settles or replaces it. Where it is replaced or settled, or the tenant
comes back after the end, the periods that waited for a change are charged at the price of the plan
that ran, and those that waited for a move as `SC-PRIC-156` says. The early switch of an add-on
takes the place of neither, so it waits for them (`SC-BUN-106`), and so does a newer version of an
add-on that ends with them (`SC-BUN-107`).

Where it stops:

- Only a change the application names as due (`pendingPlanQueryPort`) is made, and none in a trial.
  An installation without that query makes none, and a cancellation there is decided as the
  subscription stands.
- A cancellation that takes effect by the date of the change is decided first, and the change is not
  made (`SC-CANC-043`).
- A change nobody tried refuses nothing, and another plan or a return takes its place: one the
  application does not name or describes otherwise than it is scheduled.
- Nor does a change that waits for the move of a retirement whose cause nobody removes: the
  replacement has ended, or is not sold in their rhythm or beside an add-on that ran on the date.
  Refused for it, the tenant would be held back for good. What they choose is decided on the
  subscription as it stands.
- The move of a retirement that was due before the change, and is made as the tenant asks, stands
  where the change after it cannot be made: at 49, replaced by 52 from 1 December, a tenant refused
  for a change due on 1 January pays 52 for December.
- An offer concluded on a transaction of the application's own makes no change and no move first,
  since that transaction may hold the subscription they would write. What waited for the change is
  then not charged, and the log says so; what waited for the move is charged (`SC-PRIC-156`).
- A cancellation that takes effect later leaves the move to its run. The end of an add-on alone, at
  once or beside another booked that includes it, has it made first, but not ahead of a change due
  before it. Where it cannot be made, the rest of that add-on is shown as nothing and credited once
  it is. What is due on that add-on itself is made first as well (`SC-CHG-055`).
- Where the subscription is ended at once and the change due before it cannot be made, the run that
  makes it afterwards still charges the days from its date to the end. The question before the end
  names no amount for them: it says since when the change is due, and that the time from then until
  the end is charged at the new price once it is made. Where it names no credit, it
  does not say that there is none. At 99 a month with an add-on at 3, changed from 1 December to a
  plan at 49, beside which it costs 5, and ended at once on the 10th, 14.23 and 1.45 are charged
  then. The end of an add-on alone says the same, also of a retirement's move that is still to be
  made. A change the end settles (`SC-CANC-043`) is not waited for: the end names and charges those
  days itself. Where no renewal has opened the periods before the date of what is due, trying it
  first may charge them, which the question asked before does not name. Where that moves what the
  question names, nothing ends and it is asked again.
- Where such a change is due inside a period already charged, as where the application's own minimum
  term ends there, the tenant pays another amount than where the change was made on its date. At 49,
  changed to 99 from 10 December and ended at once on the 20th, November and December cost 105.87 in
  all, and 118.72 where it was made on that day.
- A cancellation of an add-on taken back makes nothing first. That add-on has run since the date of
  what is due, which therefore ends from there what the two include together, and charges none of
  it.

_Source:_ #339 (decided 2026-12-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - no run yet, and the tenant cancels: the change is made first, and the end is that of its
          month
        - the database refuses the change as the tenant chooses another plan: refused with nothing
          written, and made when asked again
        - no run yet, and the tenant books an add-on that holds theirs: the change is made first,
          and theirs is credited once
        - both due, and the database refuses the move as the tenant chooses a plan: refused with
          nothing written, and both are made when asked again
- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - a cancellation on the last day beside the run, ${order}: one move, the last month charged
          once
- `packages/adapter-prisma/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - no run yet, and the tenant cancels: the change is made first, and the end is that of its
          month
        - the database refuses the change as the tenant chooses another plan: refused with nothing
          written, and made when asked again
        - no run yet, and the tenant books an add-on that holds theirs: the change is made first,
          and theirs is credited once
        - both due, and the database refuses the move as the tenant chooses a plan: refused with
          nothing written, and both are made when asked again
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - a cancellation on the last day beside the run, ${order}: one move, the last month charged
          once
- `packages/nest/tests/a-cancellation-that-has-landed-makes-the-move-that-was-due-first.test.js`
    - a cancellation while a retirement’s move is due and not made
        - ${when}, and December costs 52
    - December costs 52 where a cancellation has landed as it is declared
        - and no renewal had opened December
        - and the account fails at that moment: the next run charges it
        - and ${what} since the month ended
        - and a change to ECO was scheduled for that end, which it settles
        - and Planner was booked since a change to ECO, which it settles: no add-on ends
        - and it is declared twice at once: one move, and one charge
        - and the run of the moves comes at that moment, ${which}
        - and only the second declaration ends the contract: a run makes the move
    - a cancellation that has landed as it is declared
        - is not held up by a move that cannot be made, ${when}
        - makes no move told for the very end
        - changes nothing where no version was retired
- `packages/nest/tests/a-change-and-a-move-are-both-made-after-the-end.test.js`
    - the tenant comes back after the end before any run came
        - ${what}: both are made first, beside an add-on booked in between
- `packages/nest/tests/a-change-of-plan-makes-the-retirement-move-that-was-due-first.test.js`
    - a change of plan between the date of a retirement and its run
        - ${what}, ${when}
        - a retirement that is not due yet moves nothing, and the change is asked once
        - without retirements wired, the change goes through as asked
        - a move that cannot be made and a change scheduled for its date: the change is made without
          it, and the tenant is asked again
        - a move that cannot be made keeps nobody from changing, and is recorded as by the run
    - a version offered, taken between the date of a retirement and its run
        - ${when}: December is charged at the replacement, the version taken from January
        - where the move cannot be made, the version offered is taken all the same
- `packages/nest/tests/a-change-of-rhythm-before-a-late-renewal-charges-the-time-between.test.js`
    - a scheduled change is due as the tenant asks for another
        - it is made first: December costs its 29, and the rest of that is set off
        - where no run makes scheduled changes, December costs what it cost
- `packages/nest/tests/a-choice-is-refused-where-the-change-before-it-fails.test.js`
    - a plan chosen while the change before it cannot be made
        - ${what}
        - where it cannot be read ${what}: refused, and the next try costs what it does on time
        - on the very day of the change: refused, asked again, and 50 more for December
        - refused each time it cannot be made, and never charged for asking
        - where the store fails at the ${place}, nothing is left behind
        - where its contract is refused, that reason is answered with the change it is about
        - refused as its contract is composed, before the lock: the same
        - where the subscription moved before every attempt, it is refused as a store that failed
        - where an add-on it ends moved under the lock, the log says why it was refused
        - where the run makes it at that moment, the page is asked again and not refused
    - a choice nothing stands in the way of
        - where ${what}: decided beside the plan that stands
        - where no run of the installation makes changes: the same
        - where the application leaves out a tenant without a contract: they pay nothing
    - what is left to a tenant whose change is refused at every try
        - neither choosing the plan they are on nor ending the add-on helps
        - they can cancel, and the subscription ends with its month
        - once the terms of the add-on are put right, the choice goes through
        - once the change is taken back in the application, the choice goes through
    - a return beside a change that cannot be made
        - refused where it fails, and the next try costs what it costs with the change made on time
        - refused for good while its contract is: the reason is named, and nothing is charged
        - an offer is refused as well, and stays open
        - where it cannot be read ${what}: neither goes through
        - that comes after the move of a retirement, made as they come back › an offer is refused,
          and concluded again each month costs what was shown
        - that comes after the move of a retirement, made as they come back › so is a return whose
          page names no amount
        - that comes after the move of a retirement, made as they come back › one whose page does is
          asked again for each of the two that moved it
        - that comes after the move of a retirement, made as they come back › refused by its
          contract, it names the plan the move carried the change over to
- `packages/nest/tests/a-choice-is-refused-where-the-move-before-its-change-fails.test.js`
    - a plan chosen while the change before it waits for a move that fails
        - ${what}: what the months cost with both made on their dates
        - ${what}, where ${why}: refused, and the same once it is removed
        - refused at every try while it fails, and the run after makes both
        - nothing of it is written, and the reason names the change it holds up
        - before the date of their change nothing is refused
        - nor where only the move is due, and no change of theirs
    - a return while the change before the end waits for a move that fails
        - ${way} is refused where ${why}, and December is charged once it is removed
    - a reason of the move that lasts
        - ${what}: nobody removes that, so the choice goes through
        - no contract is in force: the change does not wait, and the choice stands on it
        - the store no longer holds the replacement: refused until the application brings it back
        - while they are refused, they can cancel
        - while they are refused, they can end the subscription at once
        - while they are refused, they can book an add-on
    - a move or a change nobody tried refuses nothing
        - ${what}
- `packages/nest/tests/a-due-change-is-made-where-a-run-is-wired.test.js`
    - started through the platform module with the port that names due changes
        - ${action} asks the run for the change due before it
        - the start says nothing about it
    - a retirement whose move is due
        - ${action} asks for the move, where versions are retired
- `packages/nest/tests/a-due-move-is-made-before-what-ends-the-subscription.test.js`
    - a move that is due and not made, ${where}
        - is made before the tenant comes back, who is asked again once, and January charged,
          ${what}
        - is made before an offer is concluded after the end
        - is made before the subscription ends at once, and the tenant asked again once
    - a move that cannot be made
        - keeps nobody from coming back, who is asked once and charged the price of before
        - keeps nobody from ending the subscription at once
    - a tenant whose version was not retired
        - comes back after one look at the notices, asked once
        - ends the subscription at once, asked once
    - an offer concluded on the application’s own transaction makes no move, and charges what waited
      for it
- `packages/nest/tests/a-due-step-sees-what-was-concluded-while-the-run-works.test.js`
    - a tenant changes the plan while what is due is made
        - the move follows the contract the change just wrote, and they are asked again once
        - a change the application does not name took a while: the move is made all the same
- `packages/nest/tests/a-late-run-weighs-each-add-on-from-its-booking.test.js`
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
    - a choice refused for the change that could not be made weighs nothing left to it
- `packages/nest/tests/a-preview-names-what-holds-up-the-change-before-it.test.js`
    - the page of a plan change while the change before it is refused
        - names the reason and the plan of that change, as the click does: ${what}
        - names one cause once, where the contract chosen would be refused for it too
        - names nothing where ${what}
        - leaves the period before a move it looks at uncharged
        - the click answers for itself where the store fails
        - names nothing the day before the change is due
        - names nothing where no change of theirs is due, whatever refuses the move
        - names nothing where nobody can make the move, and the click goes through
    - the page of a return while the change before the end is refused
        - names the reason and the plan of that change, as the click does
        - names nothing where the store fails, and the click answers for itself
- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where retiring is wired, it also takes effect
        - the add-on routes make what is due on the plan by the same runs
- `packages/nest/tests/a-retirements-move-waits-for-a-change-scheduled-before-it.test.js`
    - a tenant who acts before either is made
        - changes the plan: both are made, and the page asks again once
        - comes back after the end: both are charged before the new subscription
        - cancels: both are made, and what then stands is cancelled
        - cancels while the change cannot be made: the move goes on waiting
        - changes the plan while the change fails: refused, and the move is not made ahead of it
        - and whose change no run can make › changes the plan: the move is made without it
        - and whose change no run can make › ends the subscription at once: the move is made without
          it, and January charged
        - and whose change no run can make › ends an add-on alone at once, which leaves the change
          due: the move goes on waiting
- `packages/nest/tests/a-return-makes-the-change-that-was-due-first.test.js`
    - a return beside a change that is due
        - a change that cannot be made refuses the return, and tried again December costs what was
          shown
        - looked at while December still cost 99: refused with nothing of the return written, and
          the page is asked again
        - a page that does not say what it showed is not compared, and December costs the price of
          the change
        - without the run that makes changes, a return makes none
        - with nothing due, the run is not asked
- `packages/nest/tests/a-scheduled-change-waits-for-the-retirements-move-due-before-it.test.js`
    - a tenant who acts before either is made
        - cancels: both are made, and it lands on the day shown
        - comes back after the end: both are made, and December is charged at the replacement
        - where the move is made and the change is not, what was read for them no longer stands
- `packages/nest/tests/a-tenant-acts-while-steps-of-a-plan-and-its-add-ons-are-due.test.js`
    - a tenant who chooses BUSINESS while a step cannot be made
        - their own change: refused, and nothing is written, the step due later on their add-on
          included
        - their own change, which the application does not name: it holds up nothing
        - the switch of their add-on: passed, and it is charged at the version it ran on
        - the move of their add-on: passed by the move and the change of their plan too
- `packages/nest/tests/a-tenant-acts-while-their-change-is-due.test.js`
    - a change of plan while the one before it is due
        - the due one is made from its date, and the page is asked again
        - where ${why}, the plan asked for is refused, and what waited waits on
        - two tabs at the same moment make it once, and both are asked again
        - the run at the same moment makes it once, and the page is asked again
        - only the change of this tenant is made, asked for in the bypass and written outside it
        - a change of another tenant alone is left as it is
        - one the query port does not name yet is left as it is
        - while the query port cannot be read, another plan is refused, and they can still leave
        - at its very moment it is due; a millisecond before, nothing is asked
        - without the run that makes them, it is replaced, and the account waits for nothing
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
    - an end at once while a change is due
        - ${ends} ends once the change is made and the credit shown is the one booked
        - where ${why}, the subscription ends all the same, and nothing uncharged is credited
        - the run that makes it after the end charges the days between them, and the question before
          the end says since when
        - where the change was due inside a month already charged, the period the run opens after
          the end is credited from the end as well
        - a change into the year is settled by the end, which names December at the monthly price
          and charges it itself
        - where no renewal came since the period before it, what trying it charges is asked about
          again
        - where it is refused, the add-on ends all the same, and nothing uncharged is credited
        - one the port does not name, or that nothing makes, stands in no end’s way
        - at the very moment of the change the subscription’s end settles it, the add-on’s does not
- `packages/nest/tests/an-add-on-booking-moves-at-its-date.test.js`
    - the move a tenant’s action has made first
        - is made where it is due
        - is made too where another request took the booking off the version meanwhile
        - is none before the date, in a trial, for a booking that is over, and without a contract in
          force
        - is not made where it stays due, and nothing is thrown
- `packages/nest/tests/an-add-on-switch-waits-for-what-is-due-first.test.js`
    - ${way}, with ${due} due ${given}
        - costs ${months.join(' / ')} where the runs come on the day
        - and the same where none has come by the 15th
    - since when a plan waits for a step that is due
        - is the earliest day among the change and the moves
        - begins at the moment the step is due, not before it
        - is no day where no run makes the step
        - is the day of a change without a contract too, which its run makes, but not of a move
        - is that day too in an installation that keeps no contracts
        - asks the application which changes are due once for however many tenants a run comes to
        - is refused, not answered as none, where it cannot be read
- `packages/nest/tests/an-add-on-version-taken-makes-the-move-that-was-due-first.test.js`
    - a version of an add-on taken between the date of its retirement and the run
        - December costs the replacement, and the version taken counts from January
        - with the run on time, the same is charged and nothing is asked twice
        - a retirement that is not due yet moves nothing: it is taken as asked
        - a move that cannot be made keeps nobody from taking it
- `packages/nest/tests/an-offer-makes-the-change-that-was-due-first.test.js`
    - an offer concluded for an ended tenant beside a change that is due
        - ${what}
        - a change that cannot be made refuses it, and concluded again December costs what was shown
        - concluded again, it answers the same and makes and charges nothing
    - an offer refused beside a change that is due
        - ${what}: the change it made stands as the run would have made it
        - ${what}, and the change cannot be made: refused for the change, and nothing is charged at
          the old price
        - beside a year that only the failed change would end: refused, and the year is not charged
    - an offer concluded where no change is to be made first
        - with nothing due: the run is not asked, and nothing more is written
        - a millisecond before the end: a subscription that runs is left as it is
        - on the caller’s transaction, which may hold the subscription the change waits for
        - on the caller’s transaction, nothing is said where ${what}
        - without one, nothing is said: the change is made
        - without ${what}, it is concluded as before
- `packages/nest/tests/the-time-since-a-retirements-date-is-charged-where-no-move-came.test.js`
    - a change of the tenant’s own is due behind a move nobody can make any more
        - is made as the tenant acts, and the time before it charged: ${what}
        - waits with the move while the tenant does nothing: ${what}
- `packages/nest/tests/what-an-add-on-costs-from-a-retirements-date.test.js`
    - Warehouse ended at once on 5 January while the move is due
        - the move is made first, and what is shown then is credited
        - a move that cannot be made leaves the month uncharged: nothing is shown, nor credited
    - an add-on that ends beside another while the move is due
        - a booking has the move to ${to} made first, and credits the rest when asked again
        - a booking is not held up by a move to ${to} that cannot be made, which credits it later
        - an end undone costs the same with the move to ${to} made ${when}
        - one that ends no other has the move made first too, and is made when asked again
- `packages/ui-vue-tenant/tests/component/a-refusal-names-what-the-page-shows.test.ts`
    - a refusal the tenant reads
        - about the change scheduled before says which one, and that nothing was changed
- `packages/ui-vue-tenant/tests/component/a-withdrawn-feature-is-told-beside-the-plan.test.ts`
    - ending at once while a feature is withdrawn
        - names a change that is due and charged once it is made › before ${ends} ends: ${language}
        - names a change that is due and charged once it is made › and says nothing of it where
          ${what}

<!-- END proof -->

### SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it

🟢 💰 A tenant on 99 a month whose version is replaced by one at 94 on 1 December, and who chose a
plan at 29 from 2 December, pays each from its own date, however late the platform's jobs come. The
run that makes a scheduled change first makes the move of a retirement that was due before it. Where
a move due on an earlier day cannot be made, the change stays due with the audit reason
`retirement-move-not-made`, and the next run tries both: made first, the change would leave the days
in between charged by nobody. An add-on's step due before either is made before it (`SC-CHG-055`).
Where no contract is in force, nothing is charged for those days, and the change does not wait.

The same holds the other way round. A tenant on a year at 490 who chose the month at 49 from 1
December, and whose version is replaced by one at 52 from 1 January, pays 49 for December and 52
from January. The run of the moves leaves such a move until the change is made, which is no failure
of the move. On the same day, the move comes before a change of the rhythm alone. Where it cannot be
made then, the change is made without it, since no day lies between the two, and the move is made
later from the same date. A tenant who changes the plan, cancels or comes back after an end has both
made in the order of their dates, and is asked again at most once, or twice where the later of the
two could only be made at a second try.

Where it stops: a move waits only for a change the application names as due
(`pendingPlanQueryPort`), since nobody makes another one. And where the change cannot be made while
the tenant ends the subscription at once, or no run can make it, as one the application describes
otherwise than it is scheduled, while they change the plan or come back, the move is made without
it: what they ask for takes the place of that change, and no run makes the move afterwards. A tenant
who then leaves it at that, and whose change can be made later, pays the replacement's price for the
days in between. Where the change was tried and failed, another plan or a return is refused
(`SC-CHG-051`), and no move is made ahead of it. So it is while the change waits for a move due on
an earlier day that was tried and failed, with the reason of the move, unless nobody removes that
reason. Where the move cannot be made while the tenant changes the plan, ends the subscription at
once or comes back, a change that takes them off the retired version is made without it, and the
days in between are charged as `SC-PRIC-156` says.

_Source:_ #339 (decided 2026-12-28)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - a retirement’s move that was due the day before: the run makes both, and each is charged
          from its date
        - both due, and the tenant cancels: both are made first, and the end is that of the change’s
          month
        - both due past the end, and the tenant comes back: both are made and charged before the new
          subscription
        - a retirement’s move due after it, and its run the first to come: the move waits, and each
          is charged from its date
        - a retirement’s move due on its day that the database refuses: the change is made without
          it, and the month costs the replacement
- `packages/adapter-prisma/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - a retirement’s move that was due the day before: the run makes both, and each is charged
          from its date
        - both due, and the tenant cancels: both are made first, and the end is that of the change’s
          month
        - both due past the end, and the tenant comes back: both are made and charged before the new
          subscription
        - a retirement’s move due after it, and its run the first to come: the move waits, and each
          is charged from its date
        - a retirement’s move due on its day that the database refuses: the change is made without
          it, and the month costs the replacement
- `packages/nest/tests/a-cancellation-that-has-landed-makes-the-move-that-was-due-first.test.js`
    - a move and a later change are both due as the tenant cancels: made by their dates, asked once
- `packages/nest/tests/a-change-and-a-move-are-both-made-after-the-end.test.js`
    - both runs come only after the subscription ended
        - ${what}: both are made, each month at its price, and once
    - the tenant sends the cancellation again after the end, before any run came
        - ${what}, where the contract ${contract}: the runs make both
- `packages/nest/tests/a-change-is-made-beside-a-move-that-fails-on-its-day.test.js`
    - a move that cannot be made on the day of the change
        - ${what}, the move made ${when}: each month is charged at the replacement
        - the year that is over does not hold who chooses BUSINESS while the move still fails
        - a choice is refused while the change waits for a move due the day before
        - one that is due the day before holds the change up, and so does one that cannot be read
- `packages/nest/tests/a-change-not-made-is-shown.test.js`
    - the move of a retirement that is due and not made
        - is shown beside the change that waits for it, each with its own reason
        - told for a day after that of a scheduled change › it waits for the change: the change
          alone is shown, and nothing is charged from its day
        - told for a day after that of a scheduled change › without any attempt on record, the
          change is the one no run came for
- `packages/nest/tests/a-change-of-plan-makes-the-retirement-move-that-was-due-first.test.js`
    - a change of plan between the date of a retirement and its run
        - a move that cannot be made and a change scheduled for its date: the change is made without
          it, and the tenant is asked again
- `packages/nest/tests/a-due-change-is-made-where-a-run-is-wired.test.js`
    - the run that makes scheduled changes asks for the move due before one, where versions are
      retired
- `packages/nest/tests/a-due-step-sees-what-was-concluded-while-the-run-works.test.js`
    - a run of the changes that has worked for five minutes
        - makes the move first in place of the contract concluded meanwhile, and December is charged
        - finds a subscription without a contract as one without: the move is recorded, and the
          change made
    - a tenant changes the plan while what is due is made
        - the move follows the contract the change just wrote, and they are asked again once
        - a change the application does not name took a while: the move is made all the same
- `packages/nest/tests/a-late-run-weighs-each-add-on-from-its-booking.test.js`
    - an add-on booked after the dates of ${what}
        - counts beside the plan of the change alone: made ${order}
    - Planner booked while a move of 1 December and a change to ECO of the 2nd are due
        - leaves Office running, and a month costs 54: made ${order}
        - booked ${when}
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - a run over several tenants asks once whose change is due, past the tenants’ policy, and holds
      up those alone
- `packages/nest/tests/a-retirements-move-waits-for-a-change-scheduled-before-it.test.js`
    - a change of rhythm due before the move, and neither made
        - the run of the moves comes first: it leaves the move, which is no failure, to the run
          after the change
        - the change fails past the date of the move, and succeeds then
        - the subscription ended in between: the move follows the change after the end
    - a tenant who acts before either is made
        - changes the plan: both are made, and the page asks again once
        - comes back after the end: both are charged before the new subscription
        - cancels: both are made, and what then stands is cancelled
        - cancels while the change cannot be made: the move goes on waiting
        - changes the plan while the change fails: refused, and the move is not made ahead of it
        - and whose change no run can make › changes the plan: the move is made without it
        - and whose change no run can make › ends the subscription at once: the move is made without
          it, and January charged
        - and whose change no run can make › ends an add-on alone at once, which leaves the change
          due: the move goes on waiting
    - a move that has no change to wait for
        - where ${what}
        - where a cancellation settles the change
        - a change of the millisecond before is waited for
    - the application’s query in the run of the moves
        - is asked where a change comes before the move, and else not
        - that throws fails the move, which is not made at a price nobody checked
- `packages/nest/tests/a-scheduled-change-waits-for-the-retirements-move-due-before-it.test.js`
    - what the months cost where the move was due before the change
        - the change ${what}: the move first, and each pays from its own date
        - as where the run of the moves came on the date
        - also where the subscription ended before any run came
    - a move that cannot be made keeps the change due
        - failing twice: recorded once each, and both are made by the run after
        - the account waits for both, however often it is brought up to date
        - the tenant chooses another plan themselves: refused, and recorded as by the run
    - a change that has no move to wait for
        - without a contract in force it is made, and the move is recorded as the run records it
        - on the very day of the move it takes the subscription off the version itself
        - in a trial, where the application names it: nothing is charged, and it is made
        - where no plan versions are retired
        - into another rhythm before the date of the move: its days are charged at the version they
          ran on
    - a change of rhythm follows the move to the replacement’s plan
        - both in the same run
        - both before a cancellation, which a page drawn before them is asked once more
        - where the application no longer names it, it is left for the next run
        - where the application’s query fails after the move, that is recorded, and the next run
          makes it
    - a tenant who acts before either is made
        - cancels: both are made, and it lands on the day shown
        - comes back after the end: both are made, and December is charged at the replacement
        - where the move is made and the change is not, what was read for them no longer stands
- `packages/nest/tests/a-switch-a-move-and-a-change-of-one-day-cost-the-same-in-any-order.test.js`
    - a switch, a move and a change of rhythm due on one day
        - made on ${day}, ${order.join(', then ')}
        - chosen while the change fails: the move is made, the choice refused, and the months cost
          the same
- `packages/ui-vue/tests/a-change-not-made-is-worded.test.js`
    - a change that waits for the move to a new version says which of the two comes first

<!-- END proof -->

### SC-CHG-043 — A due change that the application's query describes otherwise is recorded

🟢 💰 Which changes are due is what the application's own query says, and a tenant's account waits
for the one their subscription schedules (`SC-PRIC-155`). Where the query names that change but
describes it so differently that it cannot be made — the rhythm left out, the moment rounded to the
day, a cancellation the subscription does not have —, it would stay due at each run and the tenant
would get no invoice, with nothing to say why. It is written to the audit log as
`SCHEDULED_PLAN_CHANGE_FAILED` with the reason `query-disagrees` and with both readings, once until
the server restarts like the other reasons (`SC-CHG-037`).

A tenant who schedules anew in the moment the run works is not recorded: the next run makes what
they scheduled then (`SC-BUN-118`). When the subscription ends is read from the subscription, so a
query that errs in that date alone keeps no change from being made, unless it says that the
subscription was over by the date of the change.

Where it stops: a due change the query does not name at all is not recorded there. The account's own
line in the log names the tenant who waits and since when. An installation without a
`SubscriptionUsagePort` has nothing to hold the query against.

_Source:_ #339 (decided 2026-12-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-scheduled-change-comes-due-with-its-contract.test.js`
    - a change the query describes otherwise than its subscription schedules it
        - a query that ${what}: it stays due, and is audited once with both readings
        - a store that failed the night before hides none of it: each is audited for its own cause
        - of three tenants: each is audited, and the query is asked once more for all of them
        - the tenant schedules anew ${when}: nothing is recorded, and the next run makes that one
        - a query that leaves out only when it ends: the change is made, and its contract ends with
          the subscription
        - ${what}: no account waits, and nothing is recorded

<!-- END proof -->

### SC-CHG-044 — An upgrade made before a late renewal is quoted for the period that runs by then

🔵 _(Superseded on 2026-12-27 by `SC-CHG-047`.)_ 💰 A period can be over while the application's
renewal job has still to come. An upgrade in the same rhythm made in between, to a dearer plan or
to a dearer version of the plan, is quoted for what is left of the period that runs by then, and
that is what is charged, whether the renewal comes before the change or after it: from Standard at
49 a month to Pro at 99 on 21 December, with the month paid to 1 December, 17.74 for 11 of 31 days.
The rate of the tax shown is asked for the same days. A change into another rhythm is still quoted
from the period the subscription's row names.

_Source:_ #339

### SC-CHG-045 — A change that waits for the end of the term waits for the end of the period that runs

🟢 💰 A period can be over while the application's renewal job has still to come. A downgrade, a
shorter rhythm or a version that takes something away, asked for in between, takes effect at the end
of the period that runs by then, not on the day that is over: with a month paid to 1 December, a
downgrade on 10 December takes effect on 1 January, and December is charged at the plan the tenant
was on. A longer commitment still counts (`SC-CHG-002`), and in a trial the end of the trial.

_Source:_ #339 (decided 2026-12-27)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-that-waits-is-dated-to-the-period-that-runs.test.js`
    - a change asked for in between waits for the end of the period that runs
        - ${what}: ${expected.toISOString().slice(0, 10)}
        - a version of the plan that takes something away: 2027-01-01
    - the month that runs is charged at the plan the tenant was on
        - BUSINESS to STANDARD, ${when}: 99 for November and December, 49 from January
        - STANDARD by the month to the year, ${when}: 49 twice, the year from January
        - cancelled to January before, then BUSINESS to STANDARD, ${when}: the end wins

<!-- END proof -->

### SC-CHG-046 — A change made at once names what is still charged for the time before

🔵 _(Superseded on 2026-12-28 by `SC-CHG-053`.)_ 💰 A plan change made at once into a longer rhythm
first charges what the subscription still owes (`SC-PRIC-148`), and one in the same rhythm what an
add-on it ends still owes for the periods no renewal has opened, since no later run charges either.
A newer version of the plan taken at once does the same for an add-on it ends. The preview, and the
offer of the version, name that amount, net, with the days it covers and the add-ons it is for where
it is theirs alone, beside what the change itself costs and not inside it, since it stands on
invoices of its own; the tenant's page shows it before the change is confirmed. Where the change
charges nothing first, it names nothing.

Where it stops: a period of an ended add-on that a renewal has opened and nobody has charged yet is
not named by a change in the same rhythm, nor by the offer. The next run charges it, like the
plan's.

Where the charge cannot be written, the change is refused and nothing of the change is written. A
period charged before the refusal stays charged, and is charged once.

_Source:_ #339 (decided 2026-12-25)

### SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates

🟢 💰 A step that is due and was not made on its day — a change of plan or an add-on switch the tenant
scheduled, the move of a retired version of either — is made in the order of the dates, however late
the platform's jobs come and whichever comes first; on the same date, the plan's before the
add-on's. So a tenant pays each from its own date: with DMS at 15 a month switching to a version at
10 on 1 December, and the plan changing to one at 99 that includes it on 1 January, both made on 5
January, December costs 59 beside a plan at 49. A tenant who changes or activates a plan, takes a
version offered or the early switch of a retired plan version, books an add-on, ends one or the
subscription at once, or cancels on an end that has passed has all of it made first, and is asked
again once for all of it.

Where it stops:

- In a run, a step waits for one due before it. Where that one cannot be made, the later one stays
  due, a change or a move of the plan with the audit reason `add-on-step-not-made`, and the next run
  tries both. One that fails at every run holds up the later one until somebody removes the cause.
- What a tenant asks for waits for no step that cannot be made, except as `SC-CHG-051` says of their
  own change. The steps due on their add-ons are made all the same, and an add-on whose own step
  cannot be made is charged at the version it ran on. Where the tenant takes a newer version of that
  very add-on, nobody charges it for the time from the date of its step until then: with DMS at 15,
  its move of 1 December failing and a version at 30 taken on 10 January, December and January cost
  the plan alone.
- Between two add-ons, the platform's own jobs make the moves of retired versions before the
  switches, and all moves off one version before those off another. An add-on that another includes
  only from a later date on may then end from the date of its own step already. A step of the plan
  that comes after both, and what a tenant does, have them made by date.
- Of the changes of plan a tenant scheduled, an add-on waits only for one the application names as
  due (`pendingPlanQueryPort`). Nothing waits in a trial. While no contract is in force, a step of
  the plan waits for none of an add-on's: that time is charged by nobody.
- An add-on or a subscription that ended before its step was made is charged at the version it ran
  on (`SC-BUN-109`, `SC-BUN-110`). So coming back after an end makes first what is due on the plan
  alone.
- The early switch of an add-on makes nothing first. It is closed while something is due on the plan
  (`SC-BUN-106`).

_Source:_ #339 (decided 2026-12-28)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - the switch of an add-on due a month before the change that includes it: the run of the
          change makes both, each charged from its date
        - the move of an add-on due a month before that of the plan: the run of the plans makes
          both, each charged from its date
        - the run of the add-ons beside that of the change: it waits, and finds its step made
        - the run of the plans beside that of the add-ons: it waits, and each step is made once
- `packages/adapter-prisma/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - the switch of an add-on due a month before the change that includes it: the run of the
          change makes both, each charged from its date
        - the move of an add-on due a month before that of the plan: the run of the plans makes
          both, each charged from its date
        - the run of the add-ons beside that of the change: it waits, and finds its step made
        - the run of the plans beside that of the add-ons: it waits, and each step is made once
- `packages/nest/tests/a-cancellation-that-has-landed-makes-the-move-that-was-due-first.test.js`
    - a step due on an add-on where a cancellation has landed as it is declared
        - ${step} is made first, and December costs ${49 + price}
- `packages/nest/tests/a-due-change-is-made-where-a-run-is-wired.test.js`
    - a step due on an add-on
        - ${action} has it made first, once the plan’s are
        - the run that makes scheduled changes has it made before one
        - the run that makes the moves of plan versions has it made before one
- `packages/nest/tests/a-tenant-acts-while-steps-of-a-plan-and-its-add-ons-are-due.test.js`
    - what a tenant does while steps are due
        - ${what}: asked again once, then made
        - ${what}: the same where every job came on its day
    - a tenant who chooses BUSINESS while a step cannot be made
        - their own change: refused, and nothing is written, the step due later on their add-on
          included
        - their own change, which the application does not name: it holds up nothing
        - the switch of their add-on: passed, and it is charged at the version it ran on
        - the move of their add-on: passed by the move and the change of their plan too
    - a tenant who chooses ECO for February while a step of each of two add-ons is due
        - the ${what} are made by date, though the later one was booked first: DMS runs on beside
          Pack until it includes it
    - a tenant who ends the subscription at once while their change cannot be made
        - DMS at 15 ${what} a month after it: made after the end, the change prices each month
          beside the version of that month
    - an add-on booked while a change of the plan is due
        - ends the add-ons the plan of that day holds, and no other: made ${when}
        - is not refused for a plan that never comes, ${what}
        - is refused where the plan that is due already includes it
    - what a click asks again for is all that was made: it wrote nothing of its own
- `packages/nest/tests/an-add-on-booking-is-reminded-once.test.js`
    - the quarter-hour run and the add-on reminders
        - reminds last, the add-on bookings after the plans, once everything due is made
- `packages/nest/tests/an-add-on-switch-at-the-end-of-its-term-and-its-contract-are-one.test.js`
    - a switch beside the retirement of the version it leaves
        - switched for a day before its retirement and neither run came: a version its tenant asks
          for has the switch made, and nothing is left to move
- `packages/nest/tests/an-add-on-switch-waits-for-what-is-due-first.test.js`
    - since when a plan waits for a step that is due
        - asks the application which changes are due once for however many tenants a run comes to
- `packages/nest/tests/what-an-add-on-costs-from-a-retirements-date.test.js`
    - an add-on that ends beside another while the move is due
        - one that ends no other has the move made first too, and is made when asked again
- `packages/nest/tests/what-is-due-on-a-plan-and-its-add-ons-is-made-by-date.test.js`
    - a step of the plan and one of an add-on, both made late
        - ${what}: made on its day
        - ${what}: made ten days after the last, ${order}
    - an add-on moved to 20 and a month later the plan to one with it, where the account lags behind
        - it cannot be written once, after the move of the add-on: December is charged all the same
        - it cannot be written either as the plan is to move: the plan stays due until it can
        - the jobs of both begin at one moment
    - a step of the add-on beside a change of the plan on the same date
        - at the same moment, the plan comes first: DMS ends with it, and is switched no more
        - a millisecond before it, the add-on does: DMS is switched, and then ends
    - a step of the plan after one of the add-on that cannot be made
        - ${what} waits for the ${kind}, and the audit log says so once
        - ${what} is made after the ${kind} once the store is back, each month at its price
    - what a step of an add-on waits for
        - a change of plan the application names as due, which cannot be made
        - what
        - one taken back as its run is about to make it is left, and nothing is recorded
    - while no contract is in force, no step of an add-on holds up the change that writes the next
- `packages/ui-vue/tests/a-change-not-made-is-worded.test.js`
    - a change of the plan that waits for an add-on says so, whichever change it is

<!-- END proof -->

### SC-CHG-053 — A change made at once names what is still charged for the time before

🟢 💰 A plan change made at once into a longer rhythm first charges what the subscription still owes
(`SC-PRIC-148`), and one in the same rhythm what an add-on it ends still owes for the periods no
renewal has opened, since no later run charges either. A newer version of the plan taken at once,
and the early switch to a retirement's replacement, do the same for an add-on they end. A change of
the plan or its rhythm, a newer version of the plan and an end at once under a withdrawal
(`SC-CANC-024`) also charge the periods that waited for a retirement's move that never came
(`SC-PRIC-156`). The preview, the offer of the version, the terms of the early switch and the
question before such an end name that amount, net, with the days it covers and the add-ons it is for
where it is theirs alone, beside what the change itself costs and not inside it, since it stands on
invoices of its own; the tenant's page shows it before the change is confirmed, and before an end
above what is credited. A credit still to come for that time is taken off the amount; where that
leaves a credit, a return, a checkout offer and an end at once name it as what they credit. Where
the change charges nothing first, it names nothing.

Where it stops: a period of an ended add-on that a renewal has opened and nobody has charged yet,
and that waited for no such move, is not named by a change in the same rhythm, by the offer or by
the terms of the early switch. The next run charges it, like the plan's.

Where the charge cannot be written, the change is refused and nothing of the change is written. A
period charged before the refusal stays charged, and is charged once.

_Source:_ #339 (decided 2026-12-26)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - the early switch to a retired version’s replacement, against PostgreSQL
        - made before a late renewal, ending an add-on › it charges that add-on first and credits
          its rest, and leaves the plan to the renewal
        - made before a late renewal, ending an add-on › a run that charges first: the switch waits
          for the account, and nothing is charged twice
        - made before a late renewal, ending an add-on › the switch first: a run charges beside it,
          without waiting and nothing twice
        - made before a late renewal, ending an add-on › a renewal in between: refused as changed,
          the add-on charged once, and made then
    - a plan change beside what writes the account and the subscriber, against PostgreSQL
        - an upgrade before a late renewal: the add-on it ends is charged first and credited its
          rest
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - the early switch to a retired version’s replacement, against PostgreSQL
        - made before a late renewal, ending an add-on › it charges that add-on first and credits
          its rest, and leaves the plan to the renewal
        - made before a late renewal, ending an add-on › a run that charges first: the switch waits
          for the account, and nothing is charged twice
        - made before a late renewal, ending an add-on › the switch first: a run charges beside it,
          without waiting and nothing twice
        - made before a late renewal, ending an add-on › a renewal in between: refused as changed,
          the add-on charged once, and made then
    - a plan change beside what writes the account and the subscriber, against PostgreSQL
        - an upgrade before a late renewal: the add-on it ends is charged first and credited its
          rest
- `packages/nest/tests/a-change-names-what-is-still-charged-before-it.test.js`
    - the preview of a change into a longer rhythm names what is charged for the time before it
        - the month nobody charged: 49 for December, beside 964.71 for the change
        - ${what} is in the amount, and with it the preview names all the change writes
        - December is charged, and ${what}: only what is missing, from the 10th
        - two months nobody charged: one amount for both, on an invoice each
        - an account that holds nothing yet: the month the subscription is in
        - the gross of the change stands beside it, since the month is on another invoice
        - a credit still to come is taken off, and its days are not named: they were charged
        - a credit alone is nothing to pay, and is not named
    - nothing is named where the change charges nothing of the time before it
        - December is charged already, and the change costs the same
        - what
        - a subscription that ${what} is refused the change
        - a newer version of the plan, taken in the rhythm that runs
        - an activation
- `packages/nest/tests/a-change-of-rhythm-before-a-late-renewal-charges-the-time-between.test.js`
    - a change into a longer rhythm once the period is over
        - ${when}: ${due}
        - with an add-on that runs on: its month is charged too, and it goes on in either order
        - an add-on that runs on, ${lived}: it ends on ${endsOn}, paid to that day
        - a renewal that comes the day after, twice, writes nothing more
        - a subscription ${what} is refused, and nothing is named or charged
        - in the same rhythm nothing is named for the month: the renewal charges it as before
        - an installation that keeps no account charges nobody for the month, and sets nothing off
        - the preview says which period the rest is of: the one that runs, 22 of its 31 days
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - ending a subscription at once
        - names what it still charges for the time before, with its days, before and after
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - switching to a retirement replacement early ends the add-ons it includes
        - once its period is over, the switch charges DMS for December first and credits its 11 days
          left
- `packages/nest/tests/an-add-on-a-change-ends-before-a-late-renewal-is-charged-to-that-day.test.js`
    - an add-on a change in the same rhythm ends once its period is over
        - when
    - ${way} that ends an add-on once its period is over
        - charges the add-on itself and leaves the plan to the renewal
        - a renewal that comes the day after, twice, writes nothing more than the plan’s month
        - refused by the store after the month was charged: it stands, and no renewal charges it
          again
        - made again after that: nothing is named any more, and it costs the same
        - a renewal that comes while it is decided: refused as changed, the month charged once, and
          made then
        - where the month cannot be charged, it is refused with nothing written
        - in a trial nothing is named and nothing charged: the add-on ends
        - an installation that keeps no account names nothing and credits nothing
        - the add-on cancelled the day its period ended, ${what}
        - the subscription cancelled the day its period ended, ${what}
    - ${way} that ends an add-on whose own move is due and cannot be made
        - ${step}: names the month and credits its rest, as without it, and charges both
        - ${step} a month later: names the month before it and the one that waits
        - ${step}, the change refused by the store: the month waits on, and is named again
        - ${step}, the change refused and never made: December costs ${price}, once
    - what a page is told of the add-ons still to pay
        - an offer names the days of the amount beside its moments
        - a change refused names nothing: the subscription ended in between
        - a contract the account lacks is written first, once, and the change is made then
    - the early switch to a replacement, beside whatever happens at that moment
        - the card names the days of the amount beside its moments, and none of it is in the rest
        - a page that showed other add-ons ending is refused with the amount in the terms, and
          nothing is charged
        - refused as its contract is composed: nothing of the add-on is charged yet
        - a second click finds nothing to switch, and charges nothing more
        - a billing run right before it and right after it: the same amounts
        - in a trial there is no card and no switch, and nothing is charged
        - a contract the account lacks is written first, once, and the switch is made then
- `packages/nest/tests/an-offer-names-what-it-sets-off.test.js`
    - an offer names what is credited of the time before it, where no run has written that yet
- `packages/ui-vue-tenant/tests/component/a-retired-version-is-announced-beside-the-plan.test.ts`
    - what switching early still charges for the time before it, asked before it is confirmed
        - names the add-on, the days and the amount beside the credit, in ${language}
        - beside the credit, which goes to the account whole
        - says nothing where ${name}
- `packages/ui-vue-tenant/tests/component/a-withdrawn-feature-is-told-beside-the-plan.test.ts`
    - ending at once while a feature is withdrawn
        - names what it still charges for the time before › above the credit, once: ${language}
        - names what it still charges for the time before › of an add-on as of the subscription
        - names what it still charges for the time before › and nothing of it where ${what}
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - an upgrade names what it still charges for the time before it
        - ${name}: in the preview and above the confirmation, once each
        - ${name}: nothing is said of it

<!-- END proof -->

### SC-CHG-047 — A change made before a late renewal is quoted for the period that runs by then

🟢 💰 A period can be over while the application's renewal job has still to come. An upgrade in the
same rhythm made in between, to a dearer plan or to a dearer version of the plan, is quoted for what
is left of the period that runs by then: from Standard at 49 a month to Pro at 99 on 21 December,
with the month paid to 1 December, 17.74 for 11 of 31 days. An upgrade into a longer rhythm sets off
the rest of that period: to 990 a year on 10 December, 955.23, beside the 49.00 for December that
nobody has charged yet (`SC-CHG-053`). That is what is charged, whether the renewal comes before the
change or after it. The rate of the tax shown is asked for the days the change itself is charged for.

Where it stops: an installation that keeps no account charges nobody for that period, so an upgrade
into a longer rhythm sets off only the rest of the period the subscription's row names.

_Source:_ #339 (decided 2026-12-27)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-of-rhythm-before-a-late-renewal-charges-the-time-between.test.js`
    - a change into a longer rhythm once the period is over
        - ${when}: ${due}
        - with an add-on that runs on: its month is charged too, and it goes on in either order
        - an add-on that runs on, ${lived}: it ends on ${endsOn}, paid to that day
        - a renewal that comes the day after, twice, writes nothing more
        - a subscription ${what} is refused, and nothing is named or charged
        - in the same rhythm nothing is named for the month: the renewal charges it as before
        - an installation that keeps no account charges nobody for the month, and sets nothing off
        - the preview says which period the rest is of: the one that runs, 22 of its 31 days
- `packages/nest/tests/an-upgrade-before-the-renewal-costs-what-was-shown.test.js`
    - an upgrade in the same rhythm once the period is over
        - ${when}: ${order}
        - an add-on the plan includes is charged for the new month first and credited its rest
    - a newer version of the plan taken once the period is over
        - ${when}: ${order}
    - the tax of a change made once the period is over
        - ${change} is asked for the rest of the period that runs by now

<!-- END proof -->

### SC-CHG-048 — A plan change made at once is written with its contract, or not at all

🟢 💰 Otherwise a tenant could run on one plan and pay for another: Business, under a contract that
still says Standard at 49. A plan change the tenant makes at once, a switch to a newer version of
their plan taken at once, and the early switch to a retirement's replacement are written in one step
with the ends of the add-ons the plan includes and with the contract that records them. All of it
stands, or none of it does, and nothing has to be undone.

The contract is composed before anything is written. What it could refuse — the subscriber, the tax
decided for them, a plan not sold in the rhythm asked for, the catalogue's rate, an add-on that is
not sold beside the new plan — refuses the change with that reason. Where a store fails while the
change is written, or as it is committed, the tenant is refused with
`PLAN_CHANGE_CONTRACT_NOT_WRITTEN` and can try again. So they are where the version the change names
cannot be read, rather than moved to the version on sale at a price nobody quoted them; and where
the store left the subscription on another version than the contract names, for the account would
then charge nothing for the plan. Where what the contract was composed from moved before it was
written — another contract came into force, another tax rate was decided, a promo code
was redeemed or taken back —, the change is refused with `SUBSCRIPTION_CHANGED`, and the page shows
it anew.

A change in a trial ends in no contract and is not held to one; its contract is frozen when the
trial converts.

Where it stops: a promo code redeemed after the change looked for one the last time, in the moment
before it is committed, is not named by its contract. A commit the database made and whose
confirmation was lost on the way is answered as not written, although it stands; the subscription
read again shows it. An activation writes its contract after the change (`SC-CHG-027`).

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a plan change written whole or not at all, against PostgreSQL
        - a contract the database refuses, the one before it superseded: nothing stands, and the
          next change is whole
        - a commit the database refuses, everything written: nothing stands, and the next change is
          whole
    - the early switch to a retired version’s replacement, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next switch is whole
        - a commit the database refuses, everything written: nothing stands, and the next switch is
          whole
        - two at once: one is made and charged once, the other waits and is refused as changed
        - the switch first: an add-on booked waits, and joins the contract of the replacement
        - an add-on booked first: the switch waits, is refused as changed, and made again names it
        - beside two add-ons that cost more there: each keeps its price until the date, and a second
          run writes nothing
        - made before a late renewal, ending an add-on › it charges that add-on first and credits
          its rest, and leaves the plan to the renewal
        - made before a late renewal, ending an add-on › a run that charges first: the switch waits
          for the account, and nothing is charged twice
        - made before a late renewal, ending an add-on › the switch first: a run charges beside it,
          without waiting and nothing twice
        - made before a late renewal, ending an add-on › a renewal in between: refused as changed,
          the add-on charged once, and made then
    - a plan change beside a code redeemed, against PostgreSQL
        - a code redeemed once the contract is composed: the change is refused, and made again names
          it
        - a code redeemed while the change is written: neither waits, and the contract does not name
          it
    - a plan change beside what writes the account and the subscriber, against PostgreSQL
        - a run charging the account first: the change waits, and both are charged once
        - the change first: a run charges the account beside it, and both are charged once
        - a late renewal once the contract into a year is composed: the change is refused, the month
          charged once
        - a change into a year before a late renewal: the month charged, and the add-on moved on to
          it
        - an upgrade before a late renewal: the add-on it ends is charged first and credited its
          rest
        - a late renewal once an upgrade charged the add-on it ends: refused, and the month charged
          once
        - a month charged once a cancellation is decided: the tenant leaves with that month
        - a late renewal once the cancellation of an add-on is decided: refused, and asked again it
          ends with the month opened
        - a cancellation first: the change waits for the account, and charges nothing past the end
        - the change first: a join waits for its contract, and moves it
        - a join first: the change waits, is not written, and made again lands at the earlier
          subscriber
        - a join made once the contract is composed: the change is written at the earlier subscriber
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a plan change written whole or not at all, against PostgreSQL
        - a contract the database refuses, the one before it superseded: nothing stands, and the
          next change is whole
        - a commit the database refuses, everything written: nothing stands, and the next change is
          whole
    - the early switch to a retired version’s replacement, against PostgreSQL
        - a contract the database refuses: nothing stands, and the next switch is whole
        - a commit the database refuses, everything written: nothing stands, and the next switch is
          whole
        - two at once: one is made and charged once, the other waits and is refused as changed
        - the switch first: an add-on booked waits, and joins the contract of the replacement
        - an add-on booked first: the switch waits, is refused as changed, and made again names it
        - beside two add-ons that cost more there: each keeps its price until the date, and a second
          run writes nothing
        - made before a late renewal, ending an add-on › it charges that add-on first and credits
          its rest, and leaves the plan to the renewal
        - made before a late renewal, ending an add-on › a run that charges first: the switch waits
          for the account, and nothing is charged twice
        - made before a late renewal, ending an add-on › the switch first: a run charges beside it,
          without waiting and nothing twice
        - made before a late renewal, ending an add-on › a renewal in between: refused as changed,
          the add-on charged once, and made then
    - a plan change beside a code redeemed, against PostgreSQL
        - a code redeemed once the contract is composed: the change is refused, and made again names
          it
        - a code redeemed while the change is written: neither waits, and the contract does not name
          it
    - a plan change beside what writes the account and the subscriber, against PostgreSQL
        - a run charging the account first: the change waits, and both are charged once
        - the change first: a run charges the account beside it, and both are charged once
        - a late renewal once the contract into a year is composed: the change is refused, the month
          charged once
        - a change into a year before a late renewal: the month charged, and the add-on moved on to
          it
        - an upgrade before a late renewal: the add-on it ends is charged first and credited its
          rest
        - a late renewal once an upgrade charged the add-on it ends: refused, and the month charged
          once
        - a month charged once a cancellation is decided: the tenant leaves with that month
        - a late renewal once the cancellation of an add-on is decided: refused, and asked again it
          ends with the month opened
        - a cancellation first: the change waits for the account, and charges nothing past the end
        - the change first: a join waits for its contract, and moves it
        - a join first: the change waits, is not written, and made again lands at the earlier
          subscriber
        - a join made once the contract is composed: the change is written at the earlier subscriber
- `packages/nest/tests/a-change-and-its-contract-are-written-on-one-transaction.test.js`
    - where a store fails, nothing of a change stands
        - ${name}, failing at the ${place}: refused, and made when it is asked for again
        - ${name}, failing at the ${place}: due, recorded as '${REASONS[place]}', and made by the
          next run
    - what another request writes between the decision and the lock
        - ${name}, ${what}: refused as changed, with nothing of it written, and made when it is
          asked for again
        - ${name}, another change scheduled: refused as changed, with the other one standing
        - ${name}, the billing run: moves nothing, and each month costs what it does without
        - Signing booked beside an upgrade costs what it does once the upgrade is asked for again
        - the run, ${what}: decided again in the same run, and made
        - the run, another change scheduled: that one is no failure, and waits for its own run
    - what the lock does not compare is read again on its transaction
        - a code redeemed is not lost: the contract asked for again takes it off
        - a subscriber whose move changes their tax rate: refused, then agreed at the new one
        - the run decides such a change again, at the new rate
    - a contract written again while a change holds the lock, by a request that takes none
        - ${name}: refused as changed, and that contract stands alone
        - the run decides again in the same run, and makes the change
    - an add-on the plan covers, booked while the change composes its contract
        - is no refusal of the change: the tenant is asked to look again
        - ends with the change the run makes
    - a booking made while a change holds the lock
        - beside ${name}: waits, and is written into its contract
- `packages/nest/tests/a-change-binds-the-version-its-contract-names.test.js`
    - the version a change names cannot be read
        - ${name}: refused, with plan and contract as they were, and the log names the version
        - only once the charges are recorded, for a change into a year: refused as well
    - the store binds another version than the contract of the change names
        - ${name}, the version left as it was: refused, and nothing stands
        - a subscription record that does not say which version is bound: made
    - a month nobody charged yet, before a change into a year while a discount runs
        - a plan change takes 28 off the 990 of the year: 962
    - a store that fails a change made at once
        - ${name}: the log says what of whom was not written, and what the store threw
- `packages/nest/tests/a-charge-before-a-change-meets-a-cancellation.test.js`
    - what a decision or a write finds moved that no row the lock compares says
        - found by ${where}: a booking is decided again
        - found by ${where}: a change a page showed is refused as changed
- `packages/nest/tests/a-plan-change-and-its-contract-are-one.test.js`
    - a plan change made at once, whose contract is written
        - stands with it on one transaction, is charged and recorded
        - is composed whole first: the plan, the rhythm, from today
    - a plan change made at once, whose contract is refused before it is written
        - is refused with the contract’s reason, and nothing is written
        - and with a code where a store failed while it was composed
    - a plan change made at once, whose contract cannot be written with it
        - rolls back and is refused with a code where the store failed: ${cycle}
        - charges nothing from a contract that was not written
        - is told to look again where what the contract was composed from moved
        - is refused with the contract’s own code where it refused as it was written
    - a plan change made at once in a trial
        - ends in no contract: the party alone is asked, and none is composed
        - and the party cannot be asked for: refused with its code, and nothing is written
    - a plan change scheduled for the end of the period
        - is refused with a code where the party of its contract cannot be asked for, and not
          scheduled
    - a switch to a newer version made at once
        - is composed at the version offered, and written with the switch on one transaction
        - is recorded by the route as the switch it made
        - rolls back, and nothing is charged or recorded, where ${why}
        - is refused with a code too where it waits for the end of the term and the party cannot be
          asked for
    - the contract a change made at once is checked against
        - is composed at the version the change binds, not the one bound now
        - and is written nowhere where it holds
        - asks the party alone where no repository reads the version
- `packages/nest/tests/a-retirements-early-switch-and-its-contract-are-one.test.js`
    - what the months cost once the switch and its contract are one
        - onto ${replacement}, ${what}
        - onto ${replacement}, with Signing booked in another tab: refused, and made when it is
          asked for again
        - a cheaper replacement costs its own price from the next month, with none held
        - a month that begins on 31 January is held, and the next one is not
    - what the contract of the switch names
        - the version told of, where another is on sale by now
        - an add-on at the price its version has beside the replacement, whatever the installation’s
          own source says
        - the end of a subscription cancelled for later
    - a switch refused before its contract, and one without an account
        - beside an add-on without a price there: refused by the add-on’s name before one is
          composed
        - in a trial: refused, with nothing written
        - without an account: made with its contract all the same
    - a subscriber whose move changes their tax rate beside the switch
        - refused, then agreed at the new rate
- `packages/nest/tests/no-change-swallows-its-contract.test.js`
    - a freeze whose failure is only logged
        - is found where it is
        - is the one inside the helper that names the journal as what heals it
- `packages/nest/tests/the-versions-of-a-change-are-wired-where-contracts-are-frozen.test.js`
    - an installation that freezes contracts
        - without the `catalog` option reads the plan versions of its persistence bundle
        - reads those of the repository tenant billing names, before the bundle’s
        - with it starts on what the catalogue exports
        - ${what} does not start, and is told what to wire

<!-- END proof -->

### SC-CHG-049 — Taking a newer version, or a replacement early, ends each add-on it includes

🟢 💰 A subscriber who takes a newer version of their plan at once (`SC-SUB-021`), or moves to the
replacement of a retired version before its date (`SC-SUB-059`), does not pay twice for an add-on
that version includes. Every add-on running beside the plan that the version taken holds whole
together with the add-ons that stay ends at the moment the version is bound, chosen and credited as
a plan change made now chooses and credits them (`SC-CHG-054`). Its rest is set off, on the invoice
of the switch, against what the switch costs — the difference between what the contract in force
bills for the plan and the price of the version taken, for what is left of the period: a version
that costs 3.00 more for the rest of the period, taken with 7.50 left of DMS, leaves nothing to pay
and 4.50 for the account. A switch to a replacement costs nothing more until the retirement's date
(`SC-PRIC-156`), so all it credits goes to the account. The offer and the terms of the early switch
say before they are taken which add-ons end and what each credits, what is left to pay and what goes
to the account, which add-on cancelled for later runs to its day, paid for twice until then, and
which stays for the quota it adds. The page names the add-ons it showed when the switch is taken,
and a switch that would end others by now is refused with the offer or the terms as they stand, and
nothing is written. An offer that takes something away waits for the end of the term, and ends
nothing when it is taken. Where an add-on's cancellation moved, or the booking store failed, while
the add-ons end, nothing of the switch is written (`SC-BUN-118`); where the contract of the switch
cannot be written, nothing of the switch is written either, and the add-ons run on. A version taken
in a trial ends them with nothing to credit.

_Source:_ #539, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - the offer of a newer version names the add-ons taking it ends, and what each credits
        - more for more: 3.00 to pay for the version, 7.50 credited for DMS, 4.50 to the account
          (Example C)
        - where the difference is exactly the credit, nothing is left to pay and nothing goes to the
          account (Example D)
        - an improvement costs nothing, so all DMS credits goes to the account
        - the difference is taken from what the contract bills for the plan, not from its list price
        - two add-ons the version includes both end, also one held twice before (Example M)
        - an add-on the version includes only in part stays
        - one that takes something away waits for the term, credits nothing, and names DMS as ending
          then
        - taking one that takes something away cancels nothing: DMS runs until the switch takes
          effect
        - taking it while the page showed other add-ons is refused, and nothing is written
        - one that takes something away names the last day of one cancelled for after it that the
          store cannot bring forward
        - one cancelled for later that the store cannot bring forward runs on, paid twice to its
          last day
        - in a trial, DMS ends and nothing is credited
        - an add-on the version includes that adds to a quota stays, and the offer says it carries
          on for it
        - one that takes something away names no add-on that adds to a quota as ending, and names it
          as kept for it
        - yearly: 25.07 for the version, 150.41 credited for DMS, 125.34 to the account (Example F)
    - taking the offer ends the add-ons the version includes, at the moment it binds it
        - DMS ends, its end is recorded, the contract names it, and the invoice of the switch
          credits it (Example C)
        - where the difference is the credit, the invoice of the switch comes to 0.00 (Example D)
        - yearly: the version is charged 25.07 and DMS credited 150.41 on one invoice (Example F)
        - in a trial, DMS ends, nothing is recorded, and no contract is written
        - one the store cannot bring forward runs on beside the version, and nothing is credited
        - a page that showed the add-ons the offer ends takes it
        - a page that showed other add-ons ending is refused with the offer as it stands, and
          nothing moves
    - a switch whose add-ons cannot end, or whose contract cannot be written, is not made
        - where the contract cannot be written, neither the version nor the end of DMS is, and
          nothing is credited
        - a booking another request cancelled first: nothing of the switch is written, and the
          caller is told to look again
        - a booking another request removed: nothing of the switch is written, and the caller is
          told to look again
        - where the store fails on the second add-on, the first stays, nothing of the switch is
          written, and the request is refused with a code
    - switching to a retirement replacement early ends the add-ons it includes
        - the card says DMS ends and its 7.50 go to the account, as the plan costs nothing more
          until the date (Example G)
        - the switch ends DMS, the contract holds the price and names the end, and the invoice only
          credits (Example G)
        - once its period is over, the switch charges DMS for December first and credits its 11 days
          left
        - where the contract cannot be written, neither the replacement nor the end of DMS is, and
          nothing is credited
        - a booking another request cancelled first: nothing of the early switch is written, and the
          caller is told to look again
        - the card says an add-on that adds to a quota stays for it
        - the card names the last day of one cancelled for later that the store cannot bring
          forward, and the switch leaves it running
        - a page that showed the add-ons the switch ends switches
        - a page that showed ${what} add-ons ending is refused with the terms as they stand, and
          nothing moves
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - taking an offer or switching early sends the add-ons the page said end, also where it said
      none
- `packages/ui-vue-tenant/tests/component/a-newer-version-is-offered-beside-the-plan.test.ts`
    - what taking the offer now does to the add-ons beside the plan
        - names an add-on that ends with what it credits, and what goes to the account (Example C)
        - says what is left to pay where the credits do not cover the switch (Example M)
        - names the last day of one cancelled for later that runs on beside it
        - says an add-on that stays for its quota in the words a plan change uses for it
        - says nothing of add-ons where taking it touches none
        - taking it sends the add-ons the card said end and the kind of offer it showed, for the
          server to check
        - an offer that ends other add-ons by now is replaced by the one that stands, with what it
          ends
- `packages/ui-vue-tenant/tests/component/a-retired-version-is-announced-beside-the-plan.test.ts`
    - what switching early does to the add-ons beside the plan, asked before it is confirmed
        - names an add-on that ends with what it credits, all of it to the account (Example G)
        - names the last day of one cancelled for later that runs on beside it
        - says an add-on that stays for its quota in the words a plan change uses for it
        - says nothing of add-ons where the switch touches none, or the server names none
        - the switch sends the add-ons the question said end, for the server to check
        - refused because other add-ons end by now, the page reads the switch again and asks with
          what it ends now

<!-- END proof -->

### SC-CHG-050 — A contract is composed from what runs when it is written, or not written

🔵 _(Superseded on 2026-12-29 by `SC-CHG-056`.)_ 💰 Otherwise a contract could bring back an add-on
that ended a moment before, or name a plan the subscription is no longer on, and stand so in the
history an audit reads. A contract replaces the one in force only while that is as it was read when
the new one was composed.

The contract an activation, a booking or an end writes follows the change it records. Where another
took the place of the contract in force in between — a change in another tab, an operator's refresh
— the contract in force is read and the new one composed again, from the plan version bound and the
add-ons running by then, and what was composed first is not written. Where the subscription is by
then on another plan than the one the change was asked to record, nothing is written, and the error
names both. Where the contract in force moved at both attempts, the contract is refused with
`SUBSCRIPTION_CONTRACT_CHANGED`.

The contract of a plan change, or of the early switch to a plan version's replacement, is not
composed again on its own, since it is written with the change: where the contract in force moved,
neither is written (`SC-CHG-048`, `SC-CHG-037`).

Where it stops: a contract an application hands over finished
(`SubscriptionContractService.replaceActiveContract`) cannot be composed again, and is refused with
the same code where the contract in force moved while it was being replaced. And a booking or an end
that commits between a composition and its write without having replaced the contract yet is not
seen — its own contract follows, and replaces this one. An add-on whose end falls between the two is
still named: it ran as the contract begins, and is charged up to its end and no further.

_Source:_ #339

### SC-CHG-056 — A contract is composed from what runs when it is written, or not written

🟢 💰 Otherwise a contract could bring back an add-on that ended a moment before, or name a plan the
subscription is no longer on, and stand so in the history an audit reads. A contract replaces the
one in force only while that is as it was read when the new one was composed.

The contract an activation, a booking or the cancellation of an add-on writes follows the change it
records. Where another took the place of the contract in force in between — a change in another tab,
an operator's refresh — the contract in force is read and the new one composed again, from the plan
version bound and the add-ons running by then, and what was composed first is not written. Where the
subscription is by then on another plan than the one the change was asked to record, nothing is
written, and the error names both. Where the contract in force moved at both attempts, the contract
is refused with `SUBSCRIPTION_CONTRACT_CHANGED`.

The contract of a plan change, or of the early switch to a plan version's replacement, is not
composed again on its own, since it is written with the change: where the contract in force moved,
neither is written (`SC-CHG-048`, `SC-CHG-037`). Nor is the contract without an add-on ended at
once: it is written with that end (`SC-BUN-117`).

Where it stops: a contract an application hands over finished
(`SubscriptionContractService.replaceActiveContract`) cannot be composed again, and is refused with
the same code where the contract in force moved while it was being replaced. And a booking or a
cancellation that commits between a composition and its write without having replaced the contract
yet is not seen — its own contract follows, and replaces this one. An add-on whose end falls between
the two is still named: it ran as the contract begins, and is charged up to its end and no further.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-successor-replaces-the-contract-in-force.test.js`
    - replacing the contract in force
        - is refused where it moved in between: the contract handed in was not composed beside the
          new one
        - writes against the new one once the caller, having decided again, asks again
    - a plan change beside another writer
        - a successor that lost its first attempt is composed again, from what is booked by then
        - nor is one composed before another writer’s contract written over it as it was composed
        - a change that read the subscription before its cancellation writes a contract that ends
          with it
        - and one that read a later end writes the end the subscription has
        - a contract capped for a subscription that runs on again is replaced by one without an end
        - and refused where the subscription is bound to another plan by then, the other writer’s
          contract left in force
        - a plan change a moment before another writer’s successor is refused, not written beside it
        - refuses with SUBSCRIPTION_CONTRACT_CHANGED rather than write a second contract in force

<!-- END proof -->

### SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day

🟢 💰 A tenant activates a plan at 49 on 16 November, and the store fails as its contract is written.
The activation stands (`SC-CHG-027`), and it records with itself that its contract is due. The next
time the account is brought up to date, or a booking, a change of plan or an end at once comes
before that, the contract is written first, once: from the day of the activation, at the version
bound and the terms agreed then, with the add-ons and the code of the activation, ending where the
subscription ends. 49 is asked for the first month as if it had been written in time, also where the
subscription has ended since. The same goes for a tenant who was under a contract as they activated
the plan: the one that is due takes its place from the day of the activation, also where it ended in
the meantime, with the subscription or because somebody ended it alone. In that second case the one
that is due ends on the same day, and nothing is charged after it. An end that contract had already
as the tenant activated the plan is not taken over: they left it behind with it. A code redeemed
after the activation is not in it, and the contract after it records that code (`SC-PROMO-033`).

A code sent with the activation is one of it, also where the store cannot redeem it on the write of
the plan (`applyOnboardingSelection`) and it is redeemed right after. Whoever comes in between waits
for it, five minutes at most: a second click is refused as changed, and a run charges the tenant the
next time. Where the contract was written before the activation had booked its add-ons, the
activation writes its own in place of it, from the same day, and one confirmation goes out.

A booking, a change of plan or an end at once that comes before the contract is refused as changed,
once: whoever asked was shown nothing of the time under it. Before a tenant comes back after an end,
the contract is written as well, and they are asked again once where the page named an amount. Before
a tenant is deleted by the platform, it is written and its days are charged (`SC-PRIV-035`).

While it cannot be written, nothing passes it over: bringing the account up to date fails, so a job
that renews periods does not move the window; another plan and a return are refused with the reason,
or with `503` where something failed; a step on its date waits; and the deletion does not begin.
Nothing holds up who leaves: a cancellation and an end of the subscription at once stand, and the
contract written later ends with them. The cancellation is judged by the notice period the activation
agreed to, whatever the file names since (`SC-CANC-048`). The end of an add-on at once leaves the
subscription running under a contract without it, and is refused with `503` until the one before can
be written. An add-on booked in the meantime stands, and is charged from its booking where the
account finds its contract missing (`SC-PRIC-157`) before the period it was booked in is over.

Nor does the question before an end at once promise anything of the time since the activation, and
neither does its answer. They name no credit and no amount of it, but since when that time is open
and that it is charged once the contract is written. A tenant on 49 a month activates a plan at 99
on 16 November and ends the subscription at once on the 19th: 74.50 is charged once the contract can
be written, and 67.05 of it is credited.

Where it stops: an installation that binds no notice store, or whose subscriptions name no id,
records nothing, and the days until the next contract are charged by nobody. A subscription without
a contract from before is given none (`SC-SUB-055`). The add-on booked in the meantime is charged by
nobody for the days before its contract where the period it was booked in, the subscription or the
add-on itself is over by then, as after any booking whose contract could not be written. The tax is
the one decided when the contract is written, and the price of an add-on the one its version names
then. A checkout offer concluded on a transaction
of the application's own does not write the contract that is due before it: until the offer's
contract, the days are charged by nobody, or at what the contract before the activation names.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-activations-contract-beside-another.integration.test.js`
    - the contract an activation still owes, against PostgreSQL
        - two runs at once: the second waits, and one contract is written, from the activation
        - a run beside a booking: the booking waits, and its contract follows
        - a booking beside a run: refused once, and the run writes no second contract
        - a run beside a cancellation: the cancellation waits, and ends the contract
        - the contract before it ended with the subscription: the one due takes its place from its
          own day
        - a run beside that end: the run waits, and takes the place of the one that ended
        - a run before the add-on of the activation: its own contract takes the place of that one
        - an activation leaves no record of a contract where ${how}
- `packages/adapter-prisma/tests/integration/an-activations-contract-beside-another.integration.test.js`
    - the contract an activation still owes, against PostgreSQL
        - two runs at once: the second waits, and one contract is written, from the activation
        - a run beside a booking: the booking waits, and its contract follows
        - a booking beside a run: refused once, and the run writes no second contract
        - a run beside a cancellation: the cancellation waits, and ends the contract
        - the contract before it ended with the subscription: the one due takes its place from its
          own day
        - a run beside that end: the run waits, and takes the place of the one that ended
        - a run before the add-on of the activation: its own contract takes the place of that one
        - an activation leaves no record of a contract where ${how}
- `packages/core/tests/subscription-notice-mapping.test.js`
    - a notice read back
        - that the contract of an activation is due is read back as that kind, with what it holds
- `packages/nest/tests/an-activation-takes-the-place-of-a-contract-ended-since.test.js`
    - the contract the tenant left is ended before the activation has its own
        - by ${who}, with ${what}: it costs what it does on time
        - 74.50 is charged for the dearer plan and 67.05 of it credited beside the 49 of November
        - and the tenant comes back: the return is refused until it is written, and then both are
          charged
        - alone ${when}, the subscription running on: it ends there, and costs what it does on time
        - before the activation, for a later day, ${how}: the activation left that end behind
        - and one it had before is brought forward since: it ends there
        - while a run writes the one due, and another run writes it before its second attempt:
          neither is refused
        - between the activation and its own contract, with ${what}: that one takes its place all
          the same
        - alone ${when}, between the activation and its own contract: that one ends there too
- `packages/nest/tests/an-activation-whose-contract-failed-is-charged-from-its-first-day.test.js`
    - an activation whose contract the store failed to write
        - ${name}: ${isLate ? 'its contract written first' : 'on time'}
    - an activation beside a contract, its own not written, costs what it does on time
        - they had cancelled before, and activating the plan takes that back
        - name
        - and is not settled by a copy of the one they left › with the reduction of a withdrawal,
          which waits for the run
        - and is not settled by a copy of the one they left › with a renamed feature, which the
          operator carries over once it is written
    - what comes between an activation and its own contract takes nothing off it
        - ${who} before the ${before}
        - an activation that broke off before it redeemed its code holds nobody up for long
    - what the contract written later says
        - the version bound and the terms agreed then, where the catalogue and the file have moved
          on
        - the code redeemed with the activation, from its first day
        - a code redeemed after an activation without one is not in it, and the next contract
          records it
    - while the contract still cannot be written
        - charging fails, so the renewal moves no window, and asks for both months once it can
        - ${what} is refused and may be tried again, and nothing is written
        - ${what} is not taken in its place where the store comes back in between
        - an add-on is booked all the same, and the contract from the activation comes first later
        - an add-on booked meanwhile is not charged for a period that is over by then
        - an add-on booked meanwhile is charged from its booking where a run comes the day after
        - an add-on is not ended at once: refused, to be tried again, and nothing is written
        - a cancellation lands by the notice the activation agreed to, the file's ${name} since
        - a cancellation is declared all the same, and the contract written later ends with it
        - a move of a retirement waits for it, and the run makes both the next time
    - the contract is written once
        - charged twice
        - charged between the activation and its own contract: that one stands, and nobody is told
          of a failure
        - charged in between beside a contract that runs, it still names ${what}
        - looking at a change of plan writes nothing
    - what an activation records
        - that its contract is due, with the version, the rhythm, the terms and the code it agreed
          to
        - the code sent with it, as it is stored, where its store redeems it afterwards
- `packages/nest/tests/an-end-leaves-the-contract-of-the-activation-to-be-written.test.js`
    - the account after the end
        - the end stands, and the account then writes the contract to it and charges the days
        - charging fails while the contract cannot be written, and asks for the days once it can
        - an activation that took effect as the subscription was over is given none
    - the question before the end at once, and its answer
        - ${what}: names no credit and no amount, but since when the time is open
        - one activated at the very moment of the end leaves nothing open
    - a return after the end
        - ${isLate ? 'is asked for again once, and then' : 'on time'} charges both periods once
        - a page that does not say what it showed is not asked again
        - is refused while the contract cannot be written, with nothing written
        - through a checkout offer charges both periods once
        - through an offer on the application's own transaction leaves the days before uncharged
    - the deletion of the tenant
        - writes the contract and charges the days before it begins
        - does not begin while the contract cannot be written, says so, and begins once it can
        - is held for ${who} while the contract cannot be written, and says that and no failure
        - looking at what is not charged yet names none of those days and writes nothing
        - is held for a change of plan that was due before the end, the contract written by then

<!-- END proof -->
