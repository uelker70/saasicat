---
title: Prices, proration, tax and money
---

Money is the one area where an error is both invisible and unforgivable. This chapter fixes how
part-periods are calculated, what happens when arithmetic goes the wrong way, and which facts
about an amount are recorded rather than re-derived later. Some of it is decided and not yet
built; those entries say so.

### SC-PRIC-001 — SaaSiCat computes prices; the integrator bills them

🔴 _(Withdrawn on 2026-10-23.)_ 💰 `SC-SCOPE-011` covers this ground, the invoices with it. Nothing
is stored as an amount that was paid, which is also why no credit can be owed when a period is
shortened.

_Source:_ #222

### SC-PRIC-002 — A part-period is charged by days

🟢 💰 Not by whole months. Plan changes and add-on bookings then answer with the same arithmetic, so
two screens describing one situation cannot quote different figures.

_Source:_ #222

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-bundle-runs-in-step-with-its-plan.test.js`
    - what the short first period costs
        - the cycle it is charged against ends where the first period does
        - a yearly bundle is charged against a year, not a month
        - the anchor survives being walked backwards, the same as forwards
        - stepping back from January lands in December of the year before
        - a leap day retreats to the 28th, and forwards again to the 29th
        - the start it gives back is the boundary that leads to that end
    - the whole cycle a period is charged as a share of
        - ${what}: ${days} of ${ofDays} days
        - where the plan is billed on the 31st, ${what}
        - a month charged before the plan’s day moved is whole still: ${days} days
        - a year charged before the plan’s day moved is whole still
        - where neither the plan’s day nor its window is recorded, a period ends a whole cycle
        - a first month begun late never counts as more than the month around it
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - an add-on is charged its short first period, then whole ones
        - the first period for exactly that stretch of a whole month, the next in full
        - an add-on no contract names yet is not charged, and is once one does
        - one cancelled to end ${name}
        - a cancelled add-on is not charged from its effective date on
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

<!-- END proof -->

### SC-PRIC-003 — This platform never pays money back

🔵 _(Superseded on 2026-10-06 by `SC-PRIC-076`.)_ 💰 A prorated fee is floored at zero. Where a change
lowers the price, the upgrade is free rather than producing a credit, and a cancellation is never
refunded pro rata — the booking stays active and paid to the end of its period.

_Source:_ #212 · release 1.0.0-rc.6

### SC-PRIC-076 — No charge is paid back, except the unused rest of what a withdrawal ends at once

🔵 _(Superseded on 2026-12-07 by `SC-PRIC-108`.)_ 💰 A prorated fee is floored at zero. Where a change
lowers the price, the upgrade is free rather than producing a credit, and a cancellation is never
refunded pro rata — the booking stays active and paid to the end of its period. The one exception is
a subscription or a booking ended at once while a feature it holds is withdrawn: the unused rest of
what was charged is credited to the account (`SC-PRIC-075`). SaaSiCat itself never initiates a
refund.

_Source:_ #212 · release 1.0.0-rc.6 · #357

### SC-PRIC-108 — No charge is paid back, except the unused rest of what ends at once

🔵 _(Superseded on 2026-12-07 by `SC-PRIC-109`.)_ 💰 A prorated fee is floored at zero. Where a change
lowers the price of the plan, the plan's part of it is free rather than producing a credit, and a
cancellation is never refunded pro rata. Two kinds of end credit the unused rest of what was
charged: a subscription or a booking ended at once while a feature it holds is withdrawn
(`SC-PRIC-075`), and an add-on a plan change made now ends because the new plan includes it
(`SC-CHG-029`), whose rest is set off on the invoice of the change. SaaSiCat itself never initiates
a refund.

_Source:_ #212 · release 1.0.0-rc.6 · #357 · #539

### SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once

🟢 💰 A prorated fee is floored at zero. Where a change lowers the price of the plan, the plan's part
of it is free rather than producing a credit, and a cancellation is never refunded pro rata. Two
kinds of end credit the unused rest of what was charged: a subscription or a booking ended at once
while a feature it holds is withdrawn (`SC-PRIC-075`), and an add-on ended because the plan or
another add-on comes to hold every feature of it (`SC-CHG-054`, `SC-CHG-049`, `SC-CHG-031`,
`SC-BUN-085`, `SC-SUB-061`), whose rest is set off on the invoice of what ended it, or credited on
one of its own where a change made late ends it as of an add-on booked since, or on the invoice
`SC-PRIC-156` names where it ends as of a retirement's date. SaaSiCat itself never initiates a
refund.

_Source:_ #212 · release 1.0.0-rc.6 · #357 · #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - no run yet, and the tenant books an add-on that holds theirs: the change is made first,
          and theirs is credited once
- `packages/adapter-prisma/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - no run yet, and the tenant books an add-on that holds theirs: the change is made first,
          and theirs is credited once
- `packages/nest/tests/a-booking-ends-the-add-on-it-includes.test.js`
    - the route ends the add-ons the booking holds whole at the moment it starts
        - DMS ends, its end is recorded, the contract names it, and its rest is set off on one
          invoice (Example L)
- `packages/nest/tests/a-cancellation-takes-back-the-rest.test.js`
    - an add-on’s rest falls with the add-on’s charge
        - ended with the subscription, the add-on owed at nothing: its 3.67, and the plan’s rest
          stays
        - ended by a change that holds it whole: taken back under the contract that credited it
    - an add-on at 15 ended at once on the 16th, then from the 1st by a change made late
        - April cancelled, the add-on owed at ${owed}: each credit gives back what its own days lose
        - April cancelled between the two ends, the add-on owed at ${owed}, comes to the same
        - cancelled again at less: each cancellation takes back its own part
        - a take-back the operator says is not owed stays waived for both
- `packages/nest/tests/a-contract-replaced-before-it-begins-prices-nothing.test.js`
    - a contract replaced before it began, contracts listed ${order}
        - two months are charged under the contract that replaced it, each line once
        - a period that opens before the contract does is priced by the contract that replaced it
        - a discount both name runs its two months, counted from a period charged before the
          replacement
        - a discount both name runs its two months from the first period paid
        - an upgrade both name is charged once, under the contract that replaced it
- `packages/nest/tests/a-covered-add-on-is-credited-its-rest.test.js`
    - an add-on a change ends is credited its rest on the invoice of the change
        - day 15 of 30: 7.50 of DMS is set off against the 25.00 the upgrade costs (Example A)
- `packages/nest/tests/a-late-run-weighs-each-add-on-from-its-booking.test.js`
    - Plus, which holds DMS, booked after the date of ${due}
        - costs what it does on the day: made ${when}
    - an add-on ended as of a later booking is credited as of then, not on the invoice of ${due}
    - DMS ended at once after the date of ${due}, which includes it
        - ended with the move, which is made first, and costs nothing from then
    - a period of DMS credited in part at the first of two ends
        - gets the rest of what it cost at the second, and nothing from the runs after
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - taking the offer ends the add-ons the version includes, at the moment it binds it
        - DMS ends, its end is recorded, the contract names it, and the invoice of the switch
          credits it (Example C)
- `packages/nest/tests/an-immediate-change-may-not-shorten-the-term.test.js`
    - a prorated upgrade never asks for less than nothing
        - a cheaper target after a price cut is free rather than a credit
        - an ordinary upgrade still costs what it costs
        - a change that costs exactly nothing is not a free upgrade
- `packages/nest/tests/an-upgrade-runs-inside-the-paid-period.test.js`
    - the unused rest at its edges
        - on the first day of the period the whole of it is left
        - on its last day nothing is left, and the new period costs its price
        - a rest worth more than the new period makes it free, and nothing is paid out
        - a rest worth exactly the new period costs nothing and is not free
- `packages/nest/tests/what-an-add-on-costs-from-a-retirements-date.test.js`
    - Warehouse ended at once on 5 January while the move is due
        - the move is made first, and what is shown then is credited
        - a move that cannot be made leaves the month uncharged: nothing is shown, nor credited

<!-- END proof -->

### SC-PRIC-004 — "Free upgrade" and "costs nothing" are two different sentences

🟢 💰 A change that is free because the arithmetic went negative is not the same as one that costs
nothing because the two plans are priced alike, and somebody deciding is owed the difference.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-immediate-change-may-not-shorten-the-term.test.js`
    - a prorated upgrade never asks for less than nothing
        - a cheaper target after a price cut is free rather than a credit
        - an ordinary upgrade still costs what it costs
        - a change that costs exactly nothing is not a free upgrade

<!-- END proof -->

### SC-PRIC-005 — There is no proration during a trial

🟢 💰 There is no paid period to take a fraction of.

_Source:_ release 1.0.0-rc.6

### SC-PRIC-006 — The preview and the booking describe the same contract

🟢 💰 A tenant who was quoted a price and a term gets that price and that term.

_Source:_ #222

<!-- BEGIN proof -->

_Tested by:_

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
- `packages/ui-vue-tenant/tests/component/a-preview-in-flight-blocks-the-confirmation.test.ts`
    - while a replacement preview is on the wire
        - the answer to the abandoned question is taken off the screen
        - and the confirmation cannot be given
    - when the answers come back out of order
        - the outdated one does not install itself

<!-- END proof -->

### SC-PRIC-007 — An amount a tenant sees is the amount that is charged

🟢 💰 Money is held to two decimal places and never as a floating-point number, and the same
arithmetic produces the same figure in the backend, the tenant's page and the administration.
Discounts, part periods and tax do not accumulate a difference between what a page shows and what is
billed. Where a gross amount due is quoted before a tenant confirms, `SC-PRIC-122` says.

_Source:_ `docs/explanation/data-model.md` · internal engineering guidelines

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/promo-service.test.js`
    - PromoCodesService.preview — eligibility
        - valid=true with price preview for PROFESSIONAL/YEARLY/25%
- `packages/nest/tests/the-configurator-shows-the-price-that-is-charged.test.js`
    - the configurator breakdown
        - a monthly plan costs its monthly price and saves nothing
        - a yearly plan costs the yearly price its plan version carries
        - a yearly price above twelve monthly ones saves nothing rather than a negative amount
        - a promo code is previewed on the yearly price that is charged
        - a promo discount is taken off in net, not the gross amount the preview answers
        - a discount above the price takes it to nothing, not below
        - resuming the step shows the same yearly figure
- `packages/ui-vue/tests/use-subscription-draft.test.js`
    - useSubscriptionDraft — an add-on costs the chosen plan's price
        - beside a plan with an override it is charged that plan's price
        - follows the plan when the draft changes it
        - with no price beside the plan in the rhythm is neither charged nor sent, rather than 0
        - priced through one plan only is charged beside it, and dropped for a plan without it
        - is not charged while no plan is chosen, since its price depends on the plan
    - useSubscriptionDraft — Promo-Discount
        - the discount is the net amount the server previewed, off the plan and not the bundles
        - a discount above the plan price stops at the plan price
        - changing the plan or the cycle forgets the preview, and keeps the code
        - choosing the plan and cycle already chosen keeps the preview
        - clearPromo removes discount + sets status idle
        - setPromoCode clears a previous valid status
- `packages/ui-vue-tenant/tests/component/a-bundle-is-bought-in-a-rhythm.test.ts`
    - a monthly plan offers no choice
        - the card quotes the monthly price with the monthly unit
    - a yearly plan offers both
        - switching moves the price and the unit together
- `packages/ui-vue-tenant/tests/component/the-configurator-sells-what-is-priced.test.ts`
    - a promo code applied before the plan or rhythm changes
        - is asked about again, and the summary shows the new answer
        - the answer to the earlier question landing last does not replace the latest
        - the answer to the earlier question landing first does not stand
        - a code refused outright is not asked about again, a restricted one is
        - a refused code says why: in the page’s text for the reason, or in the catalogue’s
        - a code removed while its preview is out gives no discount when the answer lands
    - an add-on beside the plan a prospect has chosen
        - shows and sums the plan's price, not its own
        - follows the plan when the prospect changes it
        - with no price beside the plan in the rhythm is not available, rather than free
        - priced through one plan only is offered beside that plan, and not beside another

<!-- END proof -->

### SC-PRIC-008 — Gross, net and tax are one calculation, stated once

🔵 _(Superseded on 2026-10-04 by `SC-PRIC-065`.)_
💰 Gross follows from net and the configured rate, and the tax contained in a gross amount follows
from the same rate. Both are rounded once and mean the same thing everywhere they appear.

_Source:_ release 1.0.0-rc.7

### SC-PRIC-009 — An installation sells in one currency and applies one tax rate, both named once

🔵 _(Superseded on 2026-10-04 by `SC-PRIC-066`.)_
💰 The tax rate is required even when it is zero, so nobody is left wondering whether it was
forgotten. Changing the currency after contracts exist is a migration rather than an edit, because
a currency change must not silently relabel history.

_Source:_ #217 · #214

### SC-PRIC-010 — A yearly price is a price per year, not a monthly price with a discount attached

🟢 💰 Whatever a pricing page chooses to display.

_Source:_ `docs/reference/options.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-price-belongs-to-a-plan-and-a-rhythm.test.js`
    - the prices a store is shown
        - a bundle sold in one rhythm only says so for the other
- `packages/nest/tests/plan-catalog-importer.test.js`
    - importFromYaml: a plan without a yearly price is skipped with a warning, not given ten monthly
      prices
- `packages/nest/tests/the-configurator-shows-the-price-that-is-charged.test.js`
    - the configurator breakdown
        - a monthly plan costs its monthly price and saves nothing
        - a yearly plan costs the yearly price its plan version carries
        - a yearly price above twelve monthly ones saves nothing rather than a negative amount
        - a promo code is previewed on the yearly price that is charged
        - a promo discount is taken off in net, not the gross amount the preview answers
        - a discount above the price takes it to nothing, not below
        - resuming the step shows the same yearly figure
- `packages/ui-vue/tests/use-subscription-draft.test.js`
    - useSubscriptionDraft — cycle toggle
        - Monthly uses monthlyNet, Yearly uses yearlyNet
        - yearSavings = 12*monthly − yearly
        - a plan without a yearly price is not sold yearly, and costs nothing to show
        - a bundle without a price for the cycle is neither charged nor sent, until its cycle is
          back
- `packages/ui-vue-tenant/tests/component/the-configurator-sells-what-is-priced.test.ts`
    - a plan without a price for the chosen rhythm
        - says so on its card, cannot be chosen, and the order cannot be sent
        - is not sent when the summary emits without its button
        - becomes a plan again in the rhythm it is priced for
        - an add-on priced in the other rhythm only says so and cannot be chosen

<!-- END proof -->

### SC-PRIC-011 — A plan that is not marketed has no list price

🟢 💰 It is sold by negotiation, and no page invents a figure for it.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/public-catalog-controller.test.js`
    - listPlans returns only marketed plans in the generic format
    - a plan sold by negotiation is left out even when a figure is on file

<!-- END proof -->

### SC-PRIC-012 — A contract mixing rhythms totals one period of its own rhythm

🟢 💰 A monthly add-on beside a yearly plan counts as often as it falls due within that year, not
once.

_Source:_ release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-totals-what-its-period-costs.test.js`
    - a discount by the month in a contract by the year
        - ${what}: the year costs ${costs}
        - stays on its line as it was agreed, and the account reads all of it
        - takes its tax off with the charge it comes off
        - one that ends within the year, ${what}: ${gross} with the tax
- `packages/nest/tests/a-contracts-lines-add-up-to-its-totals.test.js`
    - a contract mixing rhythms
        - each rhythm pays its tax on its own net, and the total is what the charges come to
        - a monthly line does not take a share of the yearly line before it
        - the door holds such a contract to the weighted total, not to the lines counted once
        - names what the lines add up to and what the contract states as amounts of its currency
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a yearly contract holding a monthly add-on
        - counts the add-on as often as it falls due
        - a yearly add-on beside a yearly plan is counted once
        - each rhythm pays its tax on its own net, so the gross is what the charges come to
        - a monthly contract adds a monthly add-on as it stands
- `packages/nest/tests/tenant-subscription-bundles-refreeze.test.js`
    - add re-freezes the contract with an unchanged plan
    - ${route} asks the party about the contract it re-freezes
    - cancel re-freezes the contract
    - without a ContractFreezePort, add works unchanged
    - freeze error is non-fatal — the mutation result still comes back
    - a failed mutation triggers no freeze
    - an add-on booking brings the account up to date
        - after the contract takes the booking in
        - a journal that fails does not undo the booking
        - a cancellation charges nothing new

<!-- END proof -->

### SC-PRIC-134 — A contract counts each discount it names as often as its account takes it off

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-137`.)_ 💰 A contract totals one of its periods
(`SC-PRIC-012`), and a discount counts in it for as long as it runs: 20 a month off for two months
takes 40 off a plan at 490 a year, not 240, and 10 a month for eighteen months takes 180 off it,
since a year is paid at once. Beside a year, an add-on billed by the month that is free for three
months is counted for the other nine. Everything taken off one thing — promotions, the code, a price
held, a reduction for a feature withdrawn — shares what that thing costs, as it does in the account
(`SC-PRIC-138`), so no contract the platform writes states less than nothing.

A contract that repeats a discount while the subscription runs counts it from the first period it
prices itself, the next one the account opens. A discount that ran out by then takes nothing off it.
Its line stays, with what was agreed, because the account reads the discount there. The line keeps
the amount agreed for a period of its own rhythm; where the period of the contract takes off another
amount, the line records that amount too.

Where it stops: it counts what the contract names. A contract that an add-on booking, a change of
plan or version, or a move to a replacement composes anew from the catalogue names no discount that
runs on, except the price that move holds itself, so until those discounts are over its total is
more than the account asks; the account takes them off all the same (`SC-PRIC-138`). The contract an
offer is concluded with states the total of the offer, also where the offer repeats a discount the
account has taken for some or all of its periods. A reduction for a feature withdrawn counts for a
whole period, where the account takes off the days without the feature (`SC-PRIC-073`). Without a
charge journal, or before a period was charged, a discount counts from the day the contract begins.
A discount line an application writes into a contract of its own counts as often as its rhythm falls
due.

_Source:_ #339 (decided 2026-12-23)

### SC-PRIC-137 — A contract counts each discount it names as often as its account takes it off

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-141`.)_ 💰 A contract totals one of its periods
(`SC-PRIC-012`), and a discount counts in it for as long as it runs: 20 a month off for two months
takes 40 off a plan at 490 a year, not 240, and 10 a month for eighteen months takes 180 off it,
since a year is paid at once. Beside a year, an add-on billed by the month that is free for three
months is counted for the other nine. Everything taken off one thing — promotions, the code, a price
held, a reduction for a feature withdrawn — shares what that thing costs, as it does in the account
(`SC-PRIC-138`), so no contract the platform writes states less than nothing.

A contract that repeats a discount while the subscription runs counts it from the first period it
prices itself, the next one the account opens. A discount that ran out by then takes nothing off it.
Its line stays, with what was agreed, because the account reads the discount there. The line keeps
the amount agreed for a period of its own rhythm; where the period of the contract takes off another
amount, the line records that amount too.

A reduction for a feature withdrawn counts for the days of that period without the feature, as the
account takes it off (`SC-PRIC-073`): 10 a month takes 5 off a month of 30 days in which the feature
is missing for 15. The days are those known when the contract is written. Where no return is known,
the feature is missing to the end of the period; before the day it is withdrawn from, and once it is
back, the reduction takes nothing off. Nor does it where the version the contract names does not
grant the feature. The amount named for a whole period stays in the record of the line.

Where it stops: it counts what the contract names. A contract that an add-on booking, a change of
plan or version, or a move to a replacement composes anew from the catalogue names no discount that
runs on, except the price that move holds itself, so until those discounts are over its total is
more than the account asks; the account takes them off all the same (`SC-PRIC-138`). The contract an
offer is concluded with states the total of the offer, also where the offer repeats a discount the
account has taken for some or all of its periods. A return of the feature recorded later changes the
account and not the contract. The price that move holds counts from the day its contract begins, and
beside a year the months of an add-on are counted from the plan's day, also where the account
charges them from another. Without a charge journal, or before a period was charged, a discount
counts from the day the contract begins, and a reduction from the first period that is paid. A
discount line an application writes into a contract of its own counts as often as its rhythm falls
due.

_Source:_ #339 (decided 2026-12-24)

### SC-PRIC-139 — A contract names the discounts its account takes off, each as often as it does

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-141`.)_ 💰 A customer pays 49 a month for the plan, less 20
for three months, and books an add-on at 15 in the second month. The account asks 44 for the third,
and the contract written for the booking says 44 too: the plan at 49, the add-on at 15 and the 20
off. A contract written in the third month names the discount no longer and says 64, which is what
the account asks for the fourth.

A contract that follows another of the same agreement names each discount the account takes off from
the first period that contract prices, whatever it is written for: an add-on booked or ended,
another plan, version or rhythm, a move to a replacement, a feature withdrawn, a refresh
(`SC-ENTL-029`), or a trial converted beside a contract in force. That is a promotion, a promo code,
a price held and a reduction for a feature withdrawn alike. The discount stands there as it was
agreed, with the whole of its duration, and does not start again (`SC-PRIC-138`). One that is over
is not repeated, and a line of which one part is over names the rest (`SC-PRIC-140`).

A contract totals one of its periods (`SC-PRIC-012`), and a discount counts in it for as long as it
runs: 20 a month off for two months takes 40 off a plan at 490 a year, not 240, and 10 a month for
eighteen months takes 180 off it, since a year is paid at once. Beside a year, an add-on billed by
the month that is free for three months is counted for the other nine. Everything taken off one
thing — promotions, the code, a price held, a reduction for a feature withdrawn — shares what that
thing costs, as it does in the account, so no contract the platform writes states less than nothing.
The line keeps the amount agreed for a period of its own rhythm; where the period of the contract
takes off another amount, the line records that amount too. A discount that runs on while others
leave nothing for it, or that takes something off an add-on next month but nothing in the next year
of the plan, is named with 0. So is the price a move to a replacement holds, in the contract of that
move, where its date comes before that contract's first period.

A contract counts from the next period the account opens. A period that began before the contract
was written, and was not charged yet, is counted as gone: a discount for one month is over in a
contract written an hour into that month, because the account takes it off there.

A reduction for a feature withdrawn counts for the days of that period without the feature, as the
account takes it off (`SC-PRIC-073`): 10 a month takes 5 off a month of 30 days in which the feature
is missing for 15. The days are those known when the contract is written. Where no return is known,
the feature is missing to the end of the period; before the day it is withdrawn from, and once it is
back, the reduction takes nothing off. Nor does it where the version the contract names does not
grant the feature. The amount named for a whole period stays in the record of the line.

Where it stops: a return after an end is an agreement of its own and names no discount of the one
before. A contract that was in force on no day passes all its discounts to the one that takes its
place, since only that one can grant them. The contract an offer is concluded with states the total
of the offer, also beside a discount that runs on, and where the offer repeats one the account has
taken for some or all of its periods. A contract stays as it was written: one from before this rule
names no discount that ran on, until another takes its place. A return of the feature recorded later
changes the account and not the contract.

It also stops where the account is silent. While a trial has run out and is not converted, a
contract written in between counts its discounts from its own beginning; the conversion writes the
one that counts. Without a charge journal a discount counts from where it was agreed, one plan
period after another, and one agreed in a trial counts the trial as well; a reduction counts from
the first period that is paid. A discount line an application writes into a contract of its own
counts as often as its rhythm falls due.

_Source:_ #339 (decided 2026-12-24)

### SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does

🟢 💰 A customer pays 49 a month for the plan, less 20 for three months, and books an add-on at 15 in
the second month. The account asks 44 for the third, and the contract written for the booking says
44 too: the plan at 49, the add-on at 15 and the 20 off. A contract written in the third month names
the discount no longer and says 64, which is what the account asks for the fourth.

A contract that follows another of the same agreement names each discount the account takes off from
the first period that contract prices, whatever it is written for: an add-on booked or ended,
another plan, version or rhythm, a move to a replacement, a feature withdrawn, a refresh
(`SC-ENTL-029`), or a trial converted beside a contract in force. That is a promotion, a promo code,
a price held and a reduction for a feature withdrawn alike. The discount stands there as it was
agreed, with the whole of its duration, and does not start again (`SC-PRIC-138`). One that is over
is not repeated, and a line of which one part is over names the rest (`SC-PRIC-140`).

A contract totals one of its periods (`SC-PRIC-012`), and a discount counts in it for as long as it
runs: 20 a month off for two months takes 40 off a plan at 490 a year, not 240, and 10 a month for
eighteen months takes 180 off it, since a year is paid at once. Beside a year, an add-on billed by
the month that is free for three months is counted for the other nine. Everything taken off one
thing — promotions, the code, a price held, a reduction for a feature withdrawn — shares what that
thing costs, as it does in the account, so no contract the platform writes states less than nothing.
The line keeps the amount agreed for a period of its own rhythm; where the period of the contract
takes off another amount, the line records that amount too. A discount that runs on while others
leave nothing for it, or that takes something off an add-on next month but nothing in the next year
of the plan, is named with 0. So is the price a move to a replacement holds, in the contract of that
move, where its date comes before that contract's first period.

A contract counts from the next period the account opens. A period that began before the contract
was written, and was not charged yet, is counted as gone: a discount for one month is over in a
contract written an hour into that month, because the account takes it off there.

A reduction for a feature withdrawn counts for the days of that period without the feature, as the
account takes it off (`SC-PRIC-142`): 10 a month takes 5 off a month of 30 days in which the feature
is missing for 15. The days are those known when the contract is written. Where no return is known,
the feature is missing to the end of the period; before the day it is withdrawn from, and once it is
back, the reduction takes nothing off. Nor does it where the version the contract names does not
grant the feature. The amount named for a whole period stays in the record of the line.

Where it stops: a return after an end is an agreement of its own and names no discount of the one
before. A contract that was in force on no day passes all its discounts to the one that takes its
place, since only that one can grant them. The contract an offer is concluded with states the total
of the offer, also beside a discount that runs on, and where the offer repeats one the account has
taken for some or all of its periods. A contract stays as it was written: one from before this rule
names no discount that ran on, until another takes its place. A return of the feature recorded later
changes the account and not the contract.

It also stops where the account is silent. While a trial has run out and is not converted, a
contract written in between counts its discounts from its own beginning; the conversion writes the
one that counts. Without a charge journal a discount counts from where it was agreed, or from the end
of the trial it was agreed in, one plan period after another: where the trial was converted to begin
later than it ended, a contract leaves a discount out up to a period before it is over. A reduction
counts there from the first period that is paid. A discount line an application writes into a
contract of its own counts as often as its rhythm falls due.

_Source:_ #339 (decided 2026-12-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-into-a-year-takes-off-what-its-contract-says.test.js`
    - a change into a year while a discount runs
        - discount
        - on an add-on that follows the plan into the year: what is left, off its first charge
        - on the day a month begins that was not charged yet: counted from that day
- `packages/nest/tests/a-contract-that-has-not-begun-follows-the-add-ons.test.js`
    - an add-on the offer gives for free, cancelled before the contract begins
        - takes nothing off the plan, in the contract and in the account
        - stays so where another add-on is booked after it
        - is free again once booked again
        - is free again beside a plan that is free as well
        - keeps the one line a contract has for it and the plan, whatever is booked
        - leaves nothing for a price held and a reduction on it to take
        - leaves the code on the plan as it is
- `packages/nest/tests/a-contract-totals-what-its-period-costs.test.js`
    - a discount by the month in a contract by the year
        - ${what}: the year costs ${costs}
        - stays on its line as it was agreed, and the account reads all of it
        - takes its tax off with the charge it comes off
        - one that ends within the year, ${what}: ${gross} with the tax
    - a discount by the year in a contract by the month
        - ${what}: the month costs ${costs}
    - a reduction beside the discounts of the contract in force
        - ${what}: the month costs ${costs}
        - is on its line what it takes off, and in its mark what was named
    - a contract a change writes in place of the one in force
        - counts a price held for three months of an add-on beside a year: 601
    - a record of what a discount takes off that no platform wrote
        - ${what} is not read: the line counts as often as it falls due
    - a discount line an application takes over from a contract of the platform
        - counts as often as its rhythm falls due, ${what}
        - is refused at the total of the contract it comes from, which counted two months
        - has no way in the package to keep the record
- `packages/nest/tests/a-contract-written-later-names-what-runs-on.test.js`
    - the contract written later names ${about}
        - ${name}: ${total}
    - the contract written later
        - names of one line only the discount that runs on, and records that one
        - records each promotion and code once, however many contracts name them
        - names what is left of fourteen months at once where the plan is paid by the year
        - counts an add-on by the month from its own next month where the plan turns yearly
        - names the price a move holds after a promotion, for what that leaves of the plan
        - a code and the price held of an add-on that share a line › both come off every period they
          run in
        - a code and the price held of an add-on that share a line › a contract written later takes
          off both
        - names nothing of an agreement that ended
        - counts what is agreed again after an end from there
        - names nothing of another tenant
        - a return is an agreement of its own and names none
        - without a charge journal it counts from where it was agreed, on ${day}: ${total}
    - a discount on an add-on whose rhythm changed
        - ${what}, ${journal} a charge journal: ${total}
    - a discount agreed in a trial
        - ${what}, ${journal} a charge journal: ${total}
        - paid from later than the trial ended, without a charge journal: ${on} ${what} it
    - a contract written before the first period was charged
        - ${what}: ${total}
        - also where the tenant books an add-on, whose contract is written before the charges
        - counts an agreement concluded within a period from the next one: ${what}
        - counts the period also where the contract began after it
        - counts no period of a trial, though the subscription has a window
        - counts the period a return opened, of which the account knows only the agreement before
    - a contract copied line for line for the features it grants
        - names ${name}: ${total}
        - without a discount keeps its lines as they are
- `packages/nest/tests/a-discount-that-ran-out-is-read-where-the-platform-is-composed.test.js`
    - with a charge journal, everything that repeats a discount reads it
- `packages/nest/tests/a-discount-that-ran-out-leaves-the-contract.test.js`
    - a contract written while a discount runs out
        - ${what}: ${costs}
        - the invoice of the period that runs cancelled, ${what}: ${costs}
        - agreed in ${form} and again in two, ${what}: ${costs}
        - agreed again beside a code, ${what}: ${costs}
        - agreed again in two lines, the rest a year took off an add-on stays taken
        - without a charge journal it counts from the contract it was agreed in
        - reads the account, the bookings and the withdrawals on the transaction of its caller
        - names a discount that is over no longer, and the account books nothing twice
    - a contract that follows the bookings
        - states no discount that is over where a booking moved on
        - counts the two months left of fourteen where a booking of a year moved on
        - states none either where an add-on is booked
        - begins with all of it where it begins with the first paid month
        - counts two months of a year where an add-on is booked before it begins
- `packages/nest/tests/a-late-step-leaves-each-discount-in-its-agreement.test.js`
    - without an account, a code for two years counts from the date a change to the year prices from
- `packages/nest/tests/a-new-discount-beside-a-running-code-comes-off.test.js`
    - a promo code named again beside something new, while it runs
        - ${what}: ${asks.join(', ')}
        - by the year, a promotion of fourteen months: 340, 390, 490
        - the price of an add-on, held ${what}, is held once
        - a price held and booked under the code so far is booked once, under its own key from then
          on
        - an account charged without it so far is charged with it from its next period on
- `packages/nest/tests/a-reduction-counts-the-days-without-the-feature.test.js`
    - a reduction in a contract written while the subscription runs
        - ${what}: ${total}
        - ${what}: ${total}
        - names on its line what it takes off, and in its record what it was named at
    - a reduction no contract names yet, in one composed anew
        - ${what}: ${total}
    - a reduction the contract in force names already
        - ${what}: ${total}
        - for a feature the version it is on now does not grant: takes nothing
        - before a promotion that leaves 4 of the plan: no more than the days cost after it
        - for a booking that ended, beside another one on the version: takes nothing
        - the same booking still running: takes its days off
    - a reduction in a contract that follows the bookings
        - booked before it begins: counts the days of its first paid month
        - moved on while it runs: counts the days of the next month the account opens
- `packages/nest/tests/a-reduction-is-written-into-the-contract.test.js`
    - the reductions of a withdrawal
        - count in a trial for the days missing in the first period paid for
- `packages/nest/tests/a-reduction-takes-no-day-below-its-price.test.js`
    - a contract with two features missing from one plan
        - ${what}: ${total}, in the contract and in the account
- `packages/nest/tests/a-trial-that-ran-out-is-converted-by-the-application.test.js`
    - the plan a converted trial is paid on
        - what a contract in force since the sign-up agreed to is taken off › ${what}: ${total}
- `packages/nest/tests/an-add-on-pays-each-day-once.test.js`
    - what comes off the short period of an add-on
        - ${what}, in the account and in the contract
        - DMS free all year is stated at nothing, the plan turned yearly on ${on}
        - a feature withdrawn takes off the days it is missing in, at their share
        - DMS free and billed with a plan that turned yearly is stated at nothing, in a year of its
          price
        - a contract by the month counts it as a whole month, ${what}: ${total}
        - a contract written before the renewal ran counts from where the short period ends

<!-- END proof -->

### SC-PRIC-106 — A contract is priced only in `MONTHLY` or `YEARLY`, spelled exactly so

🟢 💰 A contract the freeze is asked to write or compose in any other rhythm — `yearly` from a
column of the application's own, an empty one, `WEEKLY` — is refused before anything is read or
priced, rather than priced as a month: a yearly subscription would otherwise be recorded at its
monthly price. The platform's routes refuse such a value at their validation; this holds the same
for what an application hands the contract freeze itself, and for a rhythm the platform reads back
from a subscription when it freezes that subscription's contract.

_Source:_ release 1.0.0-rc.34

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-billing-rhythm-is-read-as-it-is-spelled.test.js`
    - a billing rhythm is read only as it is spelled
        - MONTHLY and YEARLY are the rhythms there are, and each is read
        - a rhythm ${label} is refused, naming what it was asked for in
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a contract is composed only in a rhythm BillingCycle names
        - a freeze in a lower-case rhythm writes no contract at the monthly price
        - a full re-freeze shows no contract in an empty rhythm
        - the contract a change will write is not composed in an unknown rhythm
        - a change is not let through by a contract in a misspelt rhythm
        - the party is not asked of a contract in a rhythm it does not know
        - YEARLY is priced as a year and MONTHLY as a month

<!-- END proof -->

### SC-PRIC-107 — A preview quotes a price only in `MONTHLY` or `YEARLY`, spelled exactly so

🟢 💰 As a contract is priced (`SC-PRIC-106`). The preview of a plan change and the check made
before one, the blockers of starting an ended subscription again, and the preview of booking or
cancelling an add-on refuse any other rhythm — the one asked for, or the one the subscription holds
— before anything is priced, rather than quoting a month for a year: the tenant would be shown a
price the change would not charge.

_Source:_ release 1.0.0-rc.34

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-preview-quotes-only-a-rhythm-it-knows.test.js`
    - a plan change is previewed only in a rhythm BillingCycle names
        - a change asked for in a lower-case rhythm is not quoted as a month
        - a change asked for in no rhythm at all is not quoted as a month
        - a subscription that holds a misspelt rhythm is quoted no change
        - starting again is told no blockers in an unknown rhythm
    - an add-on is previewed only in a rhythm BillingCycle names
        - a booking beside a plan in a lower-case rhythm is not quoted
        - a booking asked for in an empty rhythm is not quoted
        - a cancellation beside a plan in an unknown rhythm is not quoted

<!-- END proof -->

### SC-PRIC-013 — Amounts of money cross the wire exactly, not as approximations

🟢 💰 So that nothing is lost between the system that computed a figure and the one that shows it.

_Source:_ release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/canonical-rows-become-records.test.js`
    - a line item row becomes a line item record
        - an amount arrives with the cent it left with

<!-- END proof -->

### SC-PRIC-014 — The number of decimal places follows the currency

🟢 💰 Two for euros, none for yen. That is a property of the currency, not a formatting preference.

_Source:_ #105

### SC-PRIC-015 — An amount records the currency it was booked in

🟢 💰 Even though only one is configured at a time. The record is not for selling in two currencies;
it is so that a row written in 2026 still means what it meant.

_Source:_ #214

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/canonical-rows-become-records.test.js`
    - a line item row becomes a line item record
        - the currency and the tax come back as the row recorded them
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - what a frozen line records about its money
        - every line names the currency and the rate the installation applies
        - and the tax it names closes the gap between its own net and gross
        - a rate of zero is recorded as zero, not left to be read as absent
        - the gross is the platform's share of the tax, not one a source sends along
        - a currency other than the euro is the one that is recorded
- `packages/nest/tests/subscription-contract-service.test.js`
    - the money facts a contract inherits from its offer
        - the rate the offer states is recorded as the percentage it is
        - and the rate it records explains the tax it records
        - every line names the currency the offer froze
        - and the tax on each closes the gap between its own net and gross
        - the discount the offer implies carries a negative tax, not a positive one
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a line item learns the money it was booked with
        - the values come from the contract the line belongs to

<!-- END proof -->

### SC-PRIC-016 — A tax rate has a validity window

🔵 _(Superseded on 2026-10-04 by `SC-PRIC-067`.)_
💰 A contract concluded at 19 % is charged 19 % for its term, whatever the rate later becomes.

_Source:_ #217 · #214

### SC-PRIC-017 — The tax rate and the tax amount are recorded, not re-derived

🟢 💰 Storing net and gross leaves the rate living in the ratio between them, and a ratio cannot be
reproduced for a rounded gross, cannot express an exempt or reverse-charge line, and does not
survive a rate change.

_Source:_ #214

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/canonical-rows-become-records.test.js`
    - a line item row becomes a line item record
        - the currency and the tax come back as the row recorded them
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - what a frozen line records about its money
        - every line names the currency and the rate the installation applies
        - and the tax it names closes the gap between its own net and gross
        - a rate of zero is recorded as zero, not left to be read as absent
        - the gross is the platform's share of the tax, not one a source sends along
        - a currency other than the euro is the one that is recorded
- `packages/nest/tests/subscription-contract-service.test.js`
    - the money facts a contract inherits from its offer
        - the rate the offer states is recorded as the percentage it is
        - and the rate it records explains the tax it records
        - every line names the currency the offer froze
        - and the tax on each closes the gap between its own net and gross
        - the discount the offer implies carries a negative tax, not a positive one
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a line item learns the money it was booked with
        - the values come from the contract the line belongs to

<!-- END proof -->

### SC-PRIC-050 — A contract's lines add up to its totals in net, gross and tax

🟢 💰 The total is what is charged and the lines are what an invoice itemises, so a document whose
lines come to a cent more or less than its total is one an auditor cannot reconcile. The tax is
computed once on the net of the charges billed together — every line of one rhythm — and each line
carries its share of it, at most a cent from its own conversion. A contract mixing rhythms
(`SC-PRIC-012`) states what its charges come to: one yearly charge and twelve monthly ones, each
rhythm taxed on its own net. A contract whose lines do not add up is refused, whoever builds it.

_Source:_ #311

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contracts-lines-add-up-to-its-totals.test.js`
    - each line carries its share of one tax computation
        - two lines that round the same way: the total is converted once, and the second line
          carries the cent
        - over price pairs and triples, with and without a discount, the lines add up and none is
          more than a cent from its own conversion
        - a rate of zero carries no tax on any line
    - a contract mixing rhythms
        - each rhythm pays its tax on its own net, and the total is what the charges come to
        - a monthly line does not take a share of the yearly line before it
        - the door holds such a contract to the weighted total, not to the lines counted once
        - names what the lines add up to and what the contract states as amounts of its currency
    - an offer and the contract concluded from it
        - the reproduction: lines that came to −0.01 under totals of 0 come to 0
        - over price pairs, with and without a code, the offer and its contract add up
        - an offer whose stored lines were each converted on their own still concludes, and its
          contract adds up
        - an offer stating a gross its lines do not come to is refused at the door, and nothing is
          stored
    - the door, approached with lines that do not add up
        - the lines a caller builds with the exported functions go through
        - a ${field} a cent off its lines, either way, is refused, and nothing is stored
        - lines each converted on their own, under a total converted once, are refused
        - a replacement whose lines do not add up leaves the contract in force
- `packages/nest/tests/each-discount-line-names-what-it-is-on.test.js`
    - the lines come to the offer’s totals to the cent, and none takes more than its item costs
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a yearly contract holding a monthly add-on
        - each rhythm pays its tax on its own net, so the gross is what the charges come to
    - what a frozen line records about its money
        - the gross is the platform's share of the tax, not one a source sends along

<!-- END proof -->

### SC-PRIC-135 — An offer, its contract and its invoices name a discount for each thing it is on

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-140`.)_ 💰 A customer who gets the plan for 29 instead of
49 and the add-on DMS free reads two amounts, not 35 off at once. What comes off the plan is one
line, a promotion and a promo code on it together, because the code is taken off what the
promotion leaves (`SC-PROMO-030`). What comes off an add-on is a line of its own that begins with
the add-on's name: "DMS: 3 Monate gratis". The offer shows those lines, the contract records them,
and the invoice and the confirmation list each under its title with its amount (`SC-LANG-014`).
Which line a discount stands on changes nothing in what is charged.

Where it stops: a contract written before this keeps its one line, also where it is written again,
and an invoice under it lists what came off the plan and what came off an add-on as two lines under
that one title. A discount line an application puts into an offer of its own stays as it was
written, and what no promotion and no code explains is one line without a name. A contract composed
anew from the catalogue names no discount that runs on (`SC-PRIC-137`).

_Source:_ #339 (decided 2026-12-23)

### SC-PRIC-140 — A discount is named for the thing it is on, and called what it takes off there

🟢 💰 A customer who gets the plan for 29 instead of 49 and the add-on DMS free reads two amounts, not
35 off at once. What comes off the plan is one line, a promotion and a promo code on it together,
because the code is taken off what the promotion leaves (`SC-PROMO-030`). What comes off an add-on
is a line of its own that begins with the add-on's name: "DMS: 3 Monate gratis". The offer shows
those lines, the contract records them, and the invoice and the confirmation list each under its
title with its amount (`SC-LANG-015`). Which line a discount stands on changes nothing in what is
charged.

A line is called what it takes off in the period it is for. A promotion for three months and a code
for one share a line, and the first invoice names both; the second names the promotion alone,
because the code took nothing off that month. The contracts written after it, the account and the
preview of a cancellation read the same way. A code that a promotion leaves nothing for is not named
on the offer either.

Where it stops: a contract and an invoice keep the titles they were written with. So a contract in
force may name a code that a later invoice under it does not, and a cancellation and its replacement
repeat the title of the invoice they correct. A title the platform would not write today stays
whole, whatever of its line is over: one an application wrote itself, and one in an earlier wording.
So does the title of a line that also holds a price. A contract written when one line stood for
everything keeps that line, also where it is written again, and an invoice under it lists what came
off the plan and what came off an add-on as two lines under that one title while both run. A
discount line an application puts into an offer of its own stays as it was written, and what no
promotion and no code explains is one line without a name.

_Source:_ #339 (decided 2026-12-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-that-has-not-begun-follows-the-add-ons.test.js`
    - an add-on the offer gives for free, cancelled before the contract begins
        - keeps the one line a contract has for it and the plan, whatever is booked
- `packages/nest/tests/a-discount-line-names-what-it-takes-off.test.js`
    - a discount is called what of it still runs, on the contract and in the account
        - what
    - the account of a subscriber
        - calls each tenant its own discount, where two took the same offer
    - an offer
        - names no code that a promotion leaves nothing for
    - an invoice
        - names the code in the month it comes off in, and not in the next
        - is corrected under the title it was issued with
        - a cancellation says what else moves by the title it was invoiced under
- `packages/nest/tests/each-discount-line-names-what-it-is-on.test.js`
    - an offer names each discount on its own line
        - what
        - each line holds the promotions and the code of what it is on, and no other
    - the lines come to the offer’s totals to the cent, and none takes more than its item costs
    - an offer an application made itself
        - keeps its own discount line, with none beside it
        - gets one line for a discount nothing explains
    - an offer stored with one line for all of its discounts
        - is concluded, and its contract names each discount
    - the lines on what the customer gets
        - the invoice takes each off under its own title
        - a contract with one line for both has both on its invoice, under the one title
        - cancelling half of the add-on takes half of its discount back, and none of the plan’s
        - the confirmation is rendered from the contract with both

<!-- END proof -->

### SC-PRIC-051 — Nothing a contract takes off is negative

🟢 💰 A discount, a promotion's amount and a promo code's amount are each zero or more. A negative
discount would be a surcharge nobody agreed to under that name, in a record that is append-only. A
contract stating one is refused.

_Source:_ #311

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contracts-lines-add-up-to-its-totals.test.js`
    - nothing a contract takes off is negative
        - ${what} resolved below zero is refused, and nothing is stored
        - a discount line that adds money is refused, even where the totals follow it
        - a discount that adds money is named as an amount of the contract’s currency
        - a discount of exactly zero goes through
        - a promotion stated above 100 % takes the plan and nothing of the add-on, and a code after
          it takes nothing
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a discount line from the source that adds money is refused before the contract in force is
      closed

<!-- END proof -->

### SC-PRIC-052 — A payment gateway that fails is answered with SaaSiCat's own code

🟢 💰 When the gateway fails — unreachable, refusing the account's keys, or answering with an error
— while opening the form for a payment method or reading a callback back, the request is refused
with `PAYMENT_GATEWAY_FAILED` and the status 502: the person at sign-up, the tenant changing its
payment method, the person a gateway's immediate confirmation is read for, and the gateway's own
webhook, which then retries. A form that failed to open records nothing, and a callback that could
not be read claims nothing. The gateway's own status and wording stay on the server: the operator
finds the failure's kind, code, status and request identifier in the log (`SC-LANG-008`,
`SC-PRIV-001`). Where this stops: a callback whose signature does not verify is refused with
`PAYMENT_CALLBACK_REJECTED` instead.

_Source:_ #318

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-sign-up-activates-on-a-confirmed-payment-method.test.js`
    - a gateway that fails to open its form at step 4
        - is answered with SaaSiCat's code and 502, and the provider's answer stays in the server
          log
        - keeps the adapter's own diagnostic in the log, with where it broke, since no status marks
          it as the provider's
- `packages/nest/tests/a-tenant-changes-its-payment-method-through-the-gateway.test.js`
    - changing it opens the gateway form, and the confirmation replaces the one in use
        - a gateway that fails to open its form is answered with SaaSiCat's code, and no setup is
          recorded
        - an immediate confirmation the gateway fails to read answers the person with SaaSiCat's
          code
    - the webhook route
        - a callback the gateway fails to read is answered with SaaSiCat's code, and nothing is
          claimed

<!-- END proof -->

### SC-PRIC-018 — Rounding happens once, when a charge is written

🟢 💰 The written figure is the truth from then on.

_Source:_ #214

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-charge-row-becomes-a-record.test.js`
    - a charge is written as the figure it was rounded to
        - as a two-place decimal string, negative for a discount
        - a sum float arithmetic leaves a hair off a cent is still that cent
        - an amount that is not a whole number of cents is refused, not rounded again
        - nothing the caller added beside the charge is written

<!-- END proof -->

### SC-PRIC-019 — A tenant can see their own account

🔴 _(Withdrawn on 2026-11-04.)_ 💰 `SC-PRIC-049` covers this ground, the billing permission with it.
Balance, what is open, and the history. An open balance a customer cannot see is a surprise at the
moment it becomes a problem; one they can see is something they can act on.

_Source:_ #214

### SC-PRIC-020 — A charge, once written, is never edited

🟢 💰 A correction is a counter-entry. A record that can be rewritten
answers what somebody thinks today, not what happened.

_Source:_ #214

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-charge-row-becomes-a-record.test.js`
    - a counter-entry
        - takes what it corrects off the charge, under its contract line, source and period
        - takes off a cent at least and what the charge asks at most
        - takes off nothing else, not ${amount}
        - of a discount, which shrinks with what it reduced › gives back a cent at least and the
          whole discount at most
        - of a discount, which shrinks with what it reduced › gives back nothing else, not ${amount}
        - is never written for a charge of nothing, which has nowhere to move
        - is never written for a correction, but for the charge it corrects
        - reads back with what it corrects, and is written with it
        - read without ${missing}, stops the read naming the row
        - read with ${what}, stops the read naming the row
        - read with an amount given back, as a discount's correction carries it, reads as written
        - read on another charge, a part of a correction stops the read naming the row
        - one that moves its charge by an amount and says why is written, a cent either way among
          them
        - ${why} is not written
    - a correction is held to the charge it names, as the store read it
        - names each charge corrected once, and nothing for a charge that corrects nothing
        - one counterEntryOf made of it fits, beside a charge that corrects nothing
        - one standing in ${where} is refused, naming what differs
        - one taking off more than the charge asks is refused
        - one moving its charge away from nothing is refused: a charge that asks gains nothing
        - of a discount › one giving back part of it fits
        - of a discount › one taking off more of it, rather than giving back, is refused
        - one naming a correction is refused
        - one naming a charge the store did not find is left to the foreign key
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - a written charge is never edited
        - a contract written later changes no charge already written

<!-- END proof -->

### SC-PRIC-053 — A charge is written once for its contract line and period, however often it is derived

🟢 💰 The platform derives an account's charges again whenever a change or a renewal asks it to, and
several may ask at once; the account does not grow by any of it. A charge's key is its
subscription, what it charges — the plan, an add-on booking, a discount — the period it belongs to
and why it arose.

_Source:_ #276 · #318

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-and-a-run-take-turns.test.js`
    - a run where no transaction runner is bound charges without a turn
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - a charge is written once
        - a second call writes nothing, and says so
        - calls at the same moment write it once between them
- `packages/nest/tests/a-withdrawn-feature-is-charged-less.test.js`
    - a reduction credited on an invoice of its own, the period’s invoice cancelled more than once
        - two runs at once after the second cancellation write its move once

<!-- END proof -->

### SC-PRIC-054 — Every period of a subscription is charged, at the price in force when it starts

🔵 _(Superseded on 2026-12-25 by `SC-PRIC-149`.)_ 💰 One by one, a period the application's renewal
job skipped as well: the next call charges it, a cycle at a time, from where the account left off. A
price a later contract states applies to the periods that start under it, and never to one already
charged.

Where it stops: a period the renewal job skipped stays uncharged

- where the subscription or the add-on ended in the gap, and that end was declared only after the
  last period the job wrote was over, or a plan change was due before it that nobody made;
- of an add-on that ended before it had a period of its own;
- where a change into another rhythm was made in the gap, or a plan change that ended the add-on.

_Source:_ #276

### SC-PRIC-149 — Every period of a subscription is charged, at the price in force when it starts

🔵 _(Superseded on 2026-12-27 by `SC-PRIC-150`.)_ 💰 One by one, a period the application's renewal
job skipped as well: the next call charges it, a cycle at a time, from where the account left off. A
price a later contract states applies to the periods that start under it, and never to one already
charged.

Where it stops: a period the renewal job skipped stays uncharged

- where the subscription or the add-on ended in the gap, and that end was declared only after the
  last period the job wrote was over, or, in an installation that makes no scheduled changes, a
  plan change was due before it that the end does not settle (`SC-CANC-043`);
- of an add-on that ended before it had a period of its own;
- where a change into another rhythm was made in the gap, or a plan change that ended the add-on.

_Source:_ #276 · #339 (decided 2026-12-25)

### SC-PRIC-150 — Every period of a subscription is charged, at the price in force when it starts

🔵 _(Superseded on 2026-12-27 by `SC-PRIC-151`.)_ 💰 One by one, a period the application's renewal
job skipped as well: the next call charges it, a cycle at a time, from where the account left off.
So it is where a cancellation was declared in the gap: every period up to the day it takes effect
is charged (`SC-CANC-044`). A price a later contract states applies to the periods that start under
it, and never to one already charged.

Where it stops: a period the renewal job skipped stays uncharged

- where the subscription or the add-on ended in the gap at once, on the moment its end was made, or,
  in an installation that makes no scheduled changes, a plan change was due before the end that the
  end does not settle (`SC-CANC-043`);
- of an add-on that ended before it had a period of its own;
- where a change into another rhythm was made in the gap, or a plan change that ended the add-on.

_Source:_ #276 · #339 (decided 2026-12-27)

### SC-PRIC-151 — Every period of a subscription is charged, at the price in force when it starts

🔵 _(Superseded on 2026-12-28 by `SC-PRIC-153`.)_ 💰 One by one, a period the application's renewal
job skipped as well: the next call charges it, a cycle at a time, from where the account left off,
and whatever opens a window of its own charges it before it does (`SC-PRIC-148`), as a change that
opens none does for an add-on it ends (`SC-CHG-046`). So does a checkout offer concluded for a
subscription that runs on once its contract has run out. An add-on moves on with that charge:
cancelled afterwards, it ends on the day it is paid to, as after a renewal on time. A change that
charged such a period and was then refused leaves it charged, and a tenant who cancels leaves at
its end and no earlier. So it is where a cancellation was declared in the gap: every period up to
the day it takes effect is charged (`SC-CANC-044`). A price a later contract states applies to the
periods that start under it, and never to one already charged. Nothing is charged for the time
between an end and a return.

Where it stops: a period the renewal job skipped stays uncharged

- where the subscription or the add-on was ended at once in the gap, on the moment that was made: as
  a feature it holds is withdrawn, as another add-on that includes it is booked or the cancellation
  of one is undone, or, a plan cancelled on the last day of its period, because an add-on was booked
  since that period ended (`SC-CANC-045`). A plan change and a newer version of the plan charge an
  add-on they end up to that moment;
- where the add-on ends as a retired version is replaced, early or on its date: the plan's
  replacement includes it, or the plan or another add-on includes its own;
- where the add-on ends on the date it was to go on to a newer version, which the plan or another
  add-on includes;
- where, in an installation that makes no scheduled changes, a plan change was due before the end
  that the end does not settle (`SC-CANC-043`);
- of an add-on that ended before it had a period of its own, unless a plan change or a newer version
  of the plan ended it;
- from the date a retirement moves the plan or the add-on to its replacement, where that move fell
  due in the gap and is not made before the new window opens: a move can fail, and an activation
  makes none (`SC-CHG-051`);
- from the date of a scheduled plan change that was due before the end, where a checkout offer is
  concluded on a transaction the application opened itself, which the server log says
  (`SC-CHG-051`), and from the date of one that is due and not made, where an offer is concluded for
  a subscription that runs on after its contract ran out.

_Source:_ #276 · #339 (decided 2026-12-27)

### SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts

🟢 💰 One by one, a period the application's renewal job skipped as well: the next call charges it,
a cycle at a time, from where the account left off, and whatever opens a window of its own charges
it before it does (`SC-PRIC-148`), as a change that opens none does for an add-on it ends
(`SC-CHG-053`). So does a checkout offer concluded for a subscription that runs on once its
contract has run out. An add-on moves on with that charge: cancelled afterwards, it ends on the
day it is paid to, as after a renewal on time. A change that charged such a period and was then
refused leaves it charged, and a tenant who cancels leaves at its end and no earlier. So it is
where a cancellation was declared in the gap: every period up to the day it takes effect is
charged (`SC-CANC-044`). A price a later contract states applies to the periods that start under
it, and never to one already charged. The contract of a scheduled change or of a retirement's move
that is made late prices the periods from the date the subscriber was told; they wait for it
uncharged (`SC-PRIC-155`, `SC-PRIC-154`). Nothing is charged for the time between an end and a
return.

Where it stops: a period the renewal job skipped stays uncharged

- where the subscription or the add-on was ended at once in the gap, on the moment that was made: as
  a feature it holds is withdrawn, as another add-on that includes it is booked or the cancellation
  of one is undone, or, a plan cancelled on the last day of its period, because an add-on was booked
  since that period ended (`SC-CANC-045`). A plan change, a newer version of the plan and the early
  switch to a retirement's replacement charge an add-on they end up to that moment;
- where the add-on ends on the date a retired version is replaced: the plan's replacement includes
  it, or the plan or another add-on includes its own. A plan change, a newer version of the plan or
  a return that finds the plan's move not made charges it up to that date first;
- where the add-on ends on the date it was to go on to a newer version, which the plan or another
  add-on includes;
- where, in an installation that makes no scheduled changes, a plan change was due before the end
  that the end does not settle (`SC-CANC-043`);
- of an add-on that ended before it had a period of its own, unless a plan change, a newer version
  of the plan or the early switch to its replacement ended it;
- from the date a retirement moves the add-on to its replacement, where that move fell due in the
  gap and is not made before the new window opens: a move can fail (`SC-CHG-051`);
- from the date of a scheduled plan change that was due before the end, where a checkout offer is
  concluded on a transaction the application opened itself, which the server log says
  (`SC-CHG-051`), and from the date of one that is due and not made, where an offer is concluded for
  a subscription that runs on after its contract ran out.

_Source:_ #276 · #339 (decided 2026-12-28)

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
        - a change into a year before a late renewal: the month charged, and the add-on moved on to
          it
        - a month charged once a cancellation is decided: the tenant leaves with that month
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
        - a change into a year before a late renewal: the month charged, and the add-on moved on to
          it
        - a month charged once a cancellation is decided: the tenant leaves with that month
- `packages/nest/tests/a-cancellation-before-a-late-renewal-lands-as-after-one-on-time.test.js`
    - what ends at once in between, as at any other time
        - one the operator ends under a withdrawal: that moment, and December stays uncharged
- `packages/nest/tests/a-change-and-a-move-are-both-made-after-the-end.test.js`
    - months of an add-on begin between the date and the move
        - ${what} (the move ${when})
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
    - a change that is not made leaves the month charged once, or not at all
        - refused by the store after the month was charged: it stands, and no renewal charges it
          again
        - cancelled the day a period ended, ${what}
        - its add-on cancelled that day, ${what}
        - a renewal that comes while it is decided: refused as changed, the month charged once, and
          made then
        - where the month cannot be charged, it is refused with nothing written
        - a contract the account lacks is written first, once, and both months are charged by it
    - a scheduled change is due as the tenant asks for another
        - it is made first: December costs its 29, and the rest of that is set off
        - where no run makes scheduled changes, December costs what it cost
    - whatever else opens a window charges the time between as well
        - an activation on a plan by the year, with an add-on it ends
        - a scheduled change into the year: every month up to its date
- `packages/nest/tests/a-charge-before-a-change-meets-a-cancellation.test.js`
    - a change that charges the next month while a cancellation is decided
        - the tenant leaves at the end of the month charged
        - a page that showed the earlier end is asked again
        - an add-on booked since keeps the end that booking set, and is decided once
    - a cancellation committed while a change waits for the account
        - a change that opens a window charges nothing past the end declared
        - one that ends an add-on charges nothing past the end of ${what}
        - ${what} takes its charge back where the add-on is cancelled as it is charged
    - the bookings a change moves on are written in the order of their ids
- `packages/nest/tests/a-due-change-is-made-where-a-run-is-wired.test.js`
    - started through the platform module, a cancellation on the day a period ended asks the account
      for the next
- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - a renewal job that runs late
        - on time, charges the one period that began
        - on ${runs}, charges ${total}: each month of the plan and of the add-on, and both rows hold
          the month that runs
        - a millisecond before a boundary the running month stays, and from the boundary the next
          one runs
        - a second run on the same day changes no window and writes no charge
        - late a second time, goes on from where the first late run left off
        - beside a yearly plan, charges the year once and the monthly add-on for each month
        - two years late, charges each year of a yearly plan and its yearly add-on
        - a month charged before as part of one long window is not charged again
    - the boundaries of the periods a late renewal charges
        - on the 31st, they fall on the 31st or on the last day of a shorter month
        - in Berlin, they keep their hour there over the change of the clocks
        - a row of ${rhythm} plan that records no billing day, run on ${runs}: as many periods, each
          once and whole
    - what changed while the renewal job did not run
        - a price that applies from a month in between is charged from that month
        - an upgrade inside a month in between costs its difference for the rest of that month
        - a discount for three months is taken off the first three, and no other
        - a cancellation that lands later: every month up to its day, none from it
    - an account the late renewal finds without a charge
        - begins with the period that runs now, and holds no less than one period of each
    - an add-on whose first renewal comes late
        - stored without a window beside a yearly plan: each month from the start of the paid year
        - stored without a window, the plan’s boundaries moved from half past two to three by the
          clocks: no period of minutes
        - booked inside a month: its share of that month, then whole months
    - a window that begins in days charged already is charged for its rest alone
    - a scheduled change comes due while the renewal is behind
        - ${when}: ${JSON.stringify(charged)}
        - ${first} before the change is made: the add-on it ends has cost its last month, once
        - a year no renewal opened is charged before the change into months closes it
        - where no run makes scheduled changes, the account waits for none and charges nothing ahead
          of the renewal
- `packages/nest/tests/a-late-run-writes-what-a-daily-run-wrote.test.js`
    - an end declared before the renewal job stood still, taking effect while it does
        - of the subscription, on a boundary: both months of the plan and of the add-on that ends
          with it
        - of the subscription, ${beside}: the plan’s months that began before it
        - of the add-on alone: its months up to the end, and the plan’s on to today
        - of an add-on a few days after a boundary, the run two days late: its share of the month
        - of the subscription inside a month: that month of the plan whole, the add-on’s share up to
          the end
        - of a yearly plan and its monthly add-on: the add-on’s months up to the end
        - is charged once, however often the job runs afterwards
        - on an account nothing was charged to yet: from the window of its row to the end
    - what a late run leaves uncharged once the end is over
        - an end at once ${what}, after the row’s window was over: no month and no credit
        - an end recorded as its date alone, as older rows hold it
        - a plan change due before the end in an installation that makes none: neither price from
          the row’s window on
        - an application that moves no window: the window of the row, and no more
- `packages/nest/tests/a-return-before-a-late-renewal-charges-the-time-between.test.js`
    - a return after an end the renewal job had not caught up with
        - ${what}, ${rhythm}, ${ran}: ${price} less ${rest}
        - with an add-on beside the plan: the amount of the time before is both of theirs
        - the route names the days of the time before beside its moments
        - on a lower plan while that month runs, ${ran}: it waits for the month to end
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - every period is charged, at the price in force when it starts
        - the first period is the activation, the next a renewal, each for its own period
        - periods a renewal skipped are charged one by one, from where the account left off
        - a later price applies to the periods that start under it, not before
        - a window opened a moment before its contract is still charged under it
        - a subscription older than its first charge starts with a renewal, not an activation
        - a yearly plan is charged its yearly line
        - a contract line in another rhythm prices nothing
    - an add-on is charged even where writing its contract failed
        - the journal writes the contract the booking missed, and charges the add-on under it
        - the contract it writes records the latest of what the missed bookings were agreed under
        - only a running add-on the contract misses makes the journal write one
        - a source that does not name the booking has the contract written once, not on every call
        - nor in a trial, nor once the subscription has ended
        - a contract write that fails leaves the rest of the account charged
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
    - the early switch to a replacement, beside whatever happens at that moment
        - the card names the days of the amount beside its moments, and none of it is in the rest
        - a page that showed other add-ons ending is refused with the amount in the terms, and
          nothing is charged
        - refused as its contract is composed: nothing of the add-on is charged yet
        - a second click finds nothing to switch, and charges nothing more
        - a billing run right before it and right after it: the same amounts
        - in a trial there is no card and no switch, and nothing is charged
        - a contract the account lacks is written first, once, and the switch is made then
- `packages/nest/tests/an-offer-after-a-contract-ran-out-charges-what-came-before.test.js`
    - an offer concluded once the contract of a running subscription ran out
        - ${where}: December and January are charged before February
        - an add-on that ran under that contract is charged for it as well
        - a change due since 1 January and not made: nothing is charged at the old price from there
          on
        - a tenant without an earlier contract owes nothing
- `packages/nest/tests/an-offer-names-what-it-sets-off.test.js`
    - an offer read by a tenant whose last month no renewal opened
        - ${what}, concluded on ${on}: due ${due}, as its first invoice asks, and the month is
          charged
- `packages/nest/tests/onboarding-subscription.test.js`
    - onboarding brings the account up to date
        - once, for the tenant, after the plan is written
        - a journal that fails does not undo the onboarding
- `packages/nest/tests/the-count-of-periods-goes-on-from-a-contract.test.js`
    - a return after a pause charges nothing for the pause
        - by the month from ${from}, ${days} days after the end
        - what
        - through an offer, ${billingCycle}
        - where a contract from before it began at the hour of the return › ${billingCycle}, through
          the return
        - where a contract from before it began at the hour of the return › ${billingCycle}, through
          an offer, first charged after its renewal
        - where the renewal was missed before the end, December is charged from its first day
        - first charged after its first renewal, from the day of the return on
    - a contract written within a period, at the hour the period began
        - ${what}, by the month
        - by the year

<!-- END proof -->

### SC-PRIC-055 — Nothing is charged in a trial, without a contract, early, or after the end

🟢 💰 A charge points at the contract line it came from, so a subscription with no contract has no
charges. A trial commits to no period. A period is charged once it has started, not when it is
known. No period that starts on or after the date a cancellation takes effect is charged.

_Source:_ #276 · #318

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - what changed while the renewal job did not run
        - a cancellation that lands later: every month up to its day, none from it
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - what is not charged
        - a trial
        - a subscription without a contract
        - a tenant without a subscriber
        - a period that has not started
        - a period starting on or after the date a cancellation takes effect
        - an add-on period from the end an older row records in canceledAt alone

<!-- END proof -->

### SC-PRIC-056 — A charge is net, and its tax is the invoice's

🟢 💰 A charge records its amount, its currency and its period, and no rate and no tax amount. The
tax adapter decides a charge's treatment when it is invoiced, from the subscriber's origin on that
day, and the invoice computes the tax once per rate (`SC-PRIC-041`); a tax recorded on the charge
would be a second figure that could differ from the invoice's by cents.

_Source:_ #276 · ADR 0013

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - a charge is net
        - it records the net amount and its currency, and no tax

<!-- END proof -->

### SC-PRIC-057 — A discount is charged for the periods it was concluded for, and no others

🔵 _(Superseded on 2026-12-23 by `SC-PRIC-130`.)_ 💰 At the amount resolved when the contract was
concluded (`SC-PROMO-015`), whatever contract is in force later: a promo code for its duration —
once, a number of months or a number of billing periods — an intro price or free months for their
months, and a percentage or an amount off, which states no duration, for the first period only.

_Source:_ #318

### SC-PRIC-130 — A discount runs as concluded, and takes no more than what it is on costs

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-131`.)_ 💰 At the amount resolved when the contract was
concluded (`SC-PROMO-015`), whatever contract is in force later: a promo code for its duration —
once, a number of months or a number of billing periods — an intro price or free months for their
months, and a percentage or an amount off, which states no duration, for the first period only.

A discount lowers a price and pays nothing out. On the plan it takes no more than the plan charged
for the period costs, whichever plan that is by then and however many discounts are on it: a code
for 20 takes 19 off a plan at 19, what is left over is lost, and beside a plan that costs enough
again it takes its 20. A promotion on an add-on takes no more than the add-on is charged for the
period: its share where the add-on is charged for some of the days, and nothing once it has ended.
An add-on booked again keeps what is left of its promotion, from the next period that begins with it
running, and so does one its operator moves to a replacement. One the contract names and nobody has
booked as a period begins keeps the promotion of that period whole. Where the plan changes between
monthly and yearly, what is left comes off the plan (`SC-PRIC-060`), worked out for each period left.

_Source:_ #339

### SC-PRIC-131 — A discount runs as concluded, off what it is on, and takes no more than that costs

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-138`.)_ 💰 At the amount resolved when the contract was
concluded (`SC-PROMO-015`), whatever contract is in force later: a promo code for its duration —
once, a number of months or a number of billing periods — an intro price or free months for their
months, and a percentage or an amount off, which states no duration, for the first period only.

A discount lowers a price and pays nothing out. On the plan it takes no more than the plan charged
for the period costs, whichever plan that is by then and however many discounts are on it: a code
for 20 takes 19 off a plan at 19, what is left over is lost, and beside a plan that costs enough
again it takes its 20.

A promotion on an add-on comes off the charge of that add-on, never off the plan. It takes the share
of its amount that the add-on is charged of its price, and together with a price held for the add-on
(`SC-BUN-096`) no more than the charge. So the tenant given an add-on for free owes nothing for it
and the plan in full. Where the add-on ends inside the month, nothing comes back for it, because
nothing was paid; where the plan is replaced or ends, its rest is worth what was paid for the plan.
An add-on nobody has booked is charged nothing, and nothing is taken off for it. One booked later,
booked again or moved by its operator to a replacement takes what is left of its months, which are
counted, as those of a discount on the plan are, from the first plan period the agreement applies
to; one charged before it was made is not discounted. Where the plan or the add-on changes between
monthly and yearly, `SC-PRIC-132` says what becomes of the rest.

Where it stops: an offer that repeats a discount of the subscription while that runs does not start
the discount anew, also where it has run out by then. The exception is a promotion on the plan that
stands beside a promo code in one of the two and without it, or beside another, in the other: the
account knows the line of the plan by its code, and by the promotion only where there is none, and
takes that promotion off for both. An entry booked before the two were told apart stays as it was
written: it counts with the plan until its period ends, and the add-on is not given the same months
again.

_Source:_ #339 (decided 2026-12-23)

### SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs

🟢 💰 At the amount resolved when the contract was concluded (`SC-PROMO-015`), whatever contract is
in force later: a promo code for its duration — once, a number of months or a number of billing
periods — an intro price or free months for their months, and a percentage or an amount off, which
states no duration, for the first period only.

A discount lowers a price and pays nothing out. On the plan it takes no more than the plan charged
for the period costs, whichever plan that is by then and however many discounts are on it: a code
for 20 takes 19 off a plan at 19, what is left over is lost, and beside a plan that costs enough
again it takes its 20.

A promotion on an add-on comes off the charge of that add-on, never off the plan. It takes the share
of its amount that the add-on is charged of its price, and together with a price held for the add-on
(`SC-BUN-096`) no more than the charge. So the tenant given an add-on for free owes nothing for it
and the plan in full. Where the add-on ends inside the month, nothing comes back for it, because
nothing was paid; where the plan is replaced or ends, its rest is worth what was paid for the plan.
An add-on nobody has booked is charged nothing, and nothing is taken off for it. One booked later,
booked again or moved by its operator to a replacement takes what is left of its months, which are
counted, as those of a discount on the plan are, from the first plan period the agreement applies
to; one charged before it was made is not discounted. Where the plan or the add-on changes between
monthly and yearly, `SC-PRIC-132` says what becomes of the rest.

A promotion or a code is one discount of its agreement, whatever stands beside it and on however
many lines: a promotion concluded beside a promo code, and named again without it or beside another,
comes off once a period and runs from where it began.

Where it stops: an offer that repeats a discount of the subscription while that runs does not start
the discount anew, also where it has run out by then. An entry booked before the two were told apart
stays as it was written: a promotion on an add-on that came off the plan counts with the plan until
its period ends, and the add-on is not given the same months again; and one that came off twice in a
period, for standing beside a promo code and without it, is not booked back.

_Source:_ #339 (decided 2026-12-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-that-has-not-begun-follows-the-add-ons.test.js`
    - an add-on the offer gives for free, cancelled before the contract begins
        - takes nothing off the plan, in the contract and in the account
        - stays so where another add-on is booked after it
        - is free again once booked again
        - is free again beside a plan that is free as well
        - keeps the one line a contract has for it and the plan, whatever is booked
        - leaves nothing for a price held and a reduction on it to take
        - leaves the code on the plan as it is
- `packages/nest/tests/a-discount-goes-with-what-it-is-on.test.js`
    - a promotion on an add-on goes with the add-on
        - what
        - one line on both: the plan’s part beside the plan, the add-on’s beside the add-on
        - two promotions on the add-on come off it together, and a code off the plan alone
        - a percentage off, which names no duration, takes the add-on’s first month
        - counts from the first month that begins with it, where it is agreed inside one
        - ends with the agreement: the add-on booked after it is owed whole
        - is not lost where the add-on is charged while the plan waits for its contract
        - is not the plan’s part of what a period opened costs
    - an entry that took a promotion on an add-on off the plan
        - beside ${onPlan} off the plan: the add-on booked after it gets the month’s promotion once
        - the rest taken ${what}: the add-on’s next period is charged ${dms}
        - the rest taken whole, and a promotion that runs into the plan’s second year
        - the rest taken whole, and the plan back to monthly while the promotion still runs
    - whatever is discounted, held, reduced and ended, the account asks what is owed of each item
    - the second month asks what is owed of each item as well, however long the discounts run
- `packages/nest/tests/a-discount-takes-no-more-than-it-is-on.test.js`
    - a discount beside a plan that costs less than the one it was agreed with
        - 20 off a plan at ${net} takes ${-off}
        - takes all of itself again once the plan costs enough
        - is lost for what is left over, and lowers no add-on beside the plan
        - a promotion and a code together take the price, not the sum of both
        - a code agreed later takes what the first one leaves
    - a promotion on an add-on
        - runs for its months beside an add-on that runs on
        - ends with the add-on: the months after cost the plan
        - takes the days of a month the add-on ends in: until ${until}, ${share}
        - is whole in a month the add-on is charged whole for, though it ends inside
        - takes the days charged in a month the add-on is booked again in, run ${daysLate} days in
        - takes no more than an add-on that got cheaper costs
        - on an add-on booked again and then moved by its operator › waits with the charge while the
          contract of the move is not written
        - on an add-on booked again and then moved by its operator › takes ${-off} off a replacement
          at ${price}
        - takes the days charged where the add-on is booked again after a gap in the month
        - is whole in a month the add-on ends with
        - runs on where the add-on is booked again
        - takes nothing where the contract names the add-on and nobody has booked it
        - takes the days charged in the month the add-on is first booked in, run ${daysLate} days in
        - takes nothing off the plan where the add-on was ${what} before its contract began
        - on the plan, runs on when an add-on ends
- `packages/nest/tests/a-new-discount-beside-a-running-code-comes-off.test.js`
    - a promo code named again beside something new, while it runs
        - ${what}: ${asks.join(', ')}
        - by the year, a promotion of fourteen months: 340, 390, 490
        - the price of an add-on, held ${what}, is held once
        - a price held and booked under the code so far is booked once, under its own key from then
          on
        - an account charged without it so far is charged with it from its next period on
    - what a discount is booked under
        - what
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - a discount is charged for the periods it was concluded for
        - a code for three months, in months one to three
        - a code for two billing periods, in the first two
        - a code once, and one that names no duration, in the first period only
        - a percentage promotion, which states no duration, in the first period only
        - an intro price for two months, in months one and two
        - a discount line that says nothing of its duration, once
        - an offer concluded during a trial is discounted from the first paid period
        - a contract written between the conclusion and the first paid period does not take it away
        - an offer concluded as a period ends is discounted from the next one
        - an offer concluded a moment after its window opened is discounted in that window, where no
          earlier contract prices it
        - an offer concluded while a charged period runs is discounted from the next one
        - a code redeemed at onboarding is taken off from the contract that records it
        - two discounts agreed at different times each run from their own contract
        - a discount a later contract carries forward counts from where it first appeared
        - a contract written again later, which carries no discount line, does not end it
- `packages/nest/tests/one-discount-line-or-several-charge-the-same.test.js`
    - a discount on an add-on nobody books takes nothing, not even off a year of the plan
    - agreed again after its agreement ended, a discount on an add-on runs anew
    - agreed again on the day everything ended at once, a discount on an add-on takes its first
      month
    - a promotion agreed once beside a promo code and once without it
        - ${what}: ${months.map((cents) =&gt; cents / 100).join(', ')} off the plan
        - and then on a line an application composed of it and a price held › the price is held
          beside what is left of the promotion
        - and then on a line an application composed of it and a price held › the price held on a
          line of its own before is held once
        - what is left of it is taken once where the plan turns yearly
        - runs anew under an agreement made after the one it was in ended
    - one line for the plan and an add-on, one of whose promotions runs already
        - ${what}: it ends when it would, and the other runs its months
        - the one on the plan, the add-on booked inside a month the plan is charged for

<!-- END proof -->

### SC-PRIC-058 — An account begins with the current window, and nothing before it is guessed

🟢 💰 Where the paid periods began is recorded nowhere a charge could be derived from: a contract
may be concluded during a trial and priced only from its end, and a window and the contract written
for it are moments apart, in either order. So an account that holds no charge yet begins with the
window its subscription is in, and an add-on booked before that is charged from there. An add-on
booked later is charged from its booking, a first charge that was missed included. A window that
moved on before anything charged it is not charged afterwards, which is why a renewal job charges a
window before it moves it (`SC-PRIC-153`).

_Source:_ #276 · #318

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - an account the late renewal finds without a charge
        - begins with the period that runs now, and holds no less than one period of each
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - an account begins with the window its subscription is in
        - not with a contract concluded during the trial before it
        - a window that moved on before anything charged it is not charged afterwards
        - an add-on whose first charge was missed is charged from its booking
        - an add-on whose window ended before the account began is not charged
        - an add-on booked in the trial is charged from the first paid window

<!-- END proof -->

### SC-PRIC-113 — A scheduled plan change is charged when the run makes it

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-146`.)_ 💰 Once the run has made a plan change on its date
(`SC-CHG-026`), the period the change opens is charged at the new price from the moment it takes
effect (`SC-CHG-028`), so its invoice follows then and not with the next renewal. Where that charge
cannot be written, the change stands and is charged by the next call that brings the account up to
date. A change left standing without its contract is charged under the one the journal writes for it
(`SC-PRIC-105`).

_Source:_ #339

### SC-PRIC-114 — What came before is charged before a change opens a billing window

🔵 _(Superseded on 2026-12-13 by `SC-PRIC-115`.)_ 💰 A plan change made at once into a longer rhythm,
an activation, a scheduled change that comes due and a return after an end each open a billing
window of their own. What the subscription owes for the periods before it is charged first, at the
price it had: a window that moved on before anything charged it is not charged afterwards
(`SC-PRIC-058`). So a month the renewal job opened and has not charged yet is not lost, and a change
into a year costs what its preview showed — the yearly price less the unused rest of that month,
beside the month itself. Where that charge cannot be written, a plan change and a return are refused
with nothing written, and a scheduled change stays due; an activation goes on, since before a first
one nothing is owed. Where the journal had to write a contract the account lacked, a plan change or
an activation is refused once as changed, to be made again.

Where it stops: a window the application moves itself is charged by the application, before it moves
it, and an account that holds no charge yet begins with the window its subscription is in.

_Source:_ #339

### SC-PRIC-115 — A change that opens a billing window first charges what came before it

🔵 _(Superseded on 2026-12-25 by `SC-PRIC-148`.)_ 💰 A plan change made at once into a longer rhythm,
an activation, a scheduled change that comes due and a return after an end each open a billing
window of their own. What the subscription owes for the periods before it is charged first, at the
price it had: a window that moved on before anything charged it is not charged afterwards
(`SC-PRIC-058`). So a month the renewal job opened and has not charged yet is not lost, and a change
into a year costs what its preview showed — the yearly price less the unused rest of that month,
beside the month itself. Where that charge cannot be written, a plan change, an activation and a
return are refused with nothing written, and a scheduled change stays due. A first activation,
before which no contract of the tenant began, owes nothing and does not wait for it, so nobody is
kept from starting. Where the journal had to write a contract the account lacked, a plan change or
an activation is refused once as changed, to be made again. A scheduled change that takes effect
when the run makes it rather than on its day, because a contract began since, is preceded by every
charge up to then.

Where it stops: a window the application moves itself is charged by the application, before it moves
it, and an account that holds no charge yet begins with the window its subscription is in.

_Source:_ #339

### SC-PRIC-148 — A change that opens a billing window first charges what came before it

🟢 💰 A plan change made at once into a longer rhythm, an activation, a scheduled change that comes
due and a return after an end each open a billing window of their own. What the subscription owes
for the periods before it is charged first, at the price it had, or from a retirement's date as
`SC-PRIC-156` says: a window that moved on before anything charged it is not charged afterwards
(`SC-PRIC-058`). So a month the renewal job opened and has not charged yet is not lost, and a change
into a year costs what its preview showed — the yearly price less the unused rest of that month,
beside the month itself. Where that charge cannot be written, a plan change, an activation and a
return are refused with nothing written, and a scheduled change stays due. A first activation,
before which no contract of the tenant began, owes nothing and does not wait for it, so nobody is
kept from starting. Where the journal had to write a contract the account lacked, a plan change or
an activation is refused once as changed, to be made again. A scheduled change is preceded by the
charges up to its date, and by none after it (`SC-PRIC-155`).

Where it stops: a window the application moves itself is charged by the application, before it moves
it, and an account that holds no charge yet begins with the window its subscription is in.

_Source:_ #339 (decided 2026-12-25)

<!-- BEGIN proof -->

_Tested by:_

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
    - a change that is not made leaves the month charged once, or not at all
        - refused by the store after the month was charged: it stands, and no renewal charges it
          again
        - cancelled the day a period ended, ${what}
        - its add-on cancelled that day, ${what}
        - a renewal that comes while it is decided: refused as changed, the month charged once, and
          made then
        - where the month cannot be charged, it is refused with nothing written
        - a contract the account lacks is written first, once, and both months are charged by it
    - whatever else opens a window charges the time between as well
        - an activation on a plan by the year, with an add-on it ends
        - a scheduled change into the year: every month up to its date
- `packages/nest/tests/a-change-that-opens-a-window-charges-what-came-before.test.js`
    - a month nobody charged is charged before a change opens a window of its own
        - ${what} into a year leaves the account as if the month had been charged in time
        - the change costs what its preview showed
        - ${what} that opens a window is refused where the journal fails, and nothing is written
        - a change that opens none is made all the same, and the next call charges the month and the
          difference
        - a downgrade, which waits for the end of the period, is scheduled all the same
        - a first activation, before which no contract began, is made all the same: nobody is kept
          from starting
        - where the account lacks a contract, ${what} is refused as changed once, while the journal
          writes it, and made then
        - a change refused for another reason leaves the account as it is
        - a change in a trial, which opens no window, is not held to it
    - a return charges what the subscription that ended still owes
        - before it opens its own window, and that one afterwards
        - where the journal fails the tenant stays ended, and nothing is written
- `packages/nest/tests/a-late-run-writes-what-a-daily-run-wrote.test.js`
    - a return after an end that took effect while the job stood still
        - ${ran ? 'after' : 'without'} the late run: no month twice, and the return’s own alone on
          its invoice
- `packages/nest/tests/a-return-before-a-late-renewal-charges-the-time-between.test.js`
    - a return after an end the renewal job had not caught up with
        - ${what}, ${rhythm}, ${ran}: ${price} less ${rest}
        - with an add-on beside the plan: the amount of the time before is both of theirs
        - the route names the days of the time before beside its moments
        - on a lower plan while that month runs, ${ran}: it waits for the month to end
- `packages/nest/tests/a-scheduled-change-is-charged-when-it-is-made.test.js`
    - the run charges the window it ends before it moves it
        - a window nobody charged is charged at its own price, beside the period the change opens
        - a period the renewal job opened on the day of the change is not charged at the price the
          change ends
        - a contract the account lacks is written first, and the change still takes effect on its
          day
        - a change whose contract one begun on its day moves to now is charged from its day, and
          nothing at the old price
        - where that fails nothing is changed, the change stays due, and the next run charges and
          makes it
    - where the platform keeps the account, the run of its scheduled changes reaches it
        - started through the platform module, it asks the journal for what came before the change
- `packages/nest/tests/an-add-on-a-change-ends-before-a-late-renewal-is-charged-to-that-day.test.js`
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
- `packages/nest/tests/an-offer-names-what-it-sets-off.test.js`
    - an offer read by a tenant whose last month no renewal opened
        - ${what}, concluded on ${on}: due ${due}, as its first invoice asks, and the month is
          charged
- `packages/nest/tests/the-account-waits-for-a-change-that-is-due.test.js`
    - what the account charges while a scheduled change is due
        - asked for what came before a change made now, it charges the periods running then
- `packages/ui-vue-tenant/tests/component/a-newer-version-is-offered-beside-the-plan.test.ts`
    - what taking the offer still charges for the time before it
        - names the add-on, its days and the amount, beside what it is credited
        - says nothing where ${name}
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - an upgrade names what it still charges for the time before it
        - ${name}: in the preview and above the confirmation, once each
        - ${name}: nothing is said of it

<!-- END proof -->

### SC-PRIC-059 — An immediate upgrade is charged as it was quoted

🔵 _(Superseded on 2026-12-15 by `SC-PRIC-117`.)_ 💰 The account records what the plan change quoted
(`SC-CHG-020`, `SC-CHG-021`), derived from the contract and the window the change leaves behind. In
the same rhythm it is the difference for what is left of the period, beside the period's own charge:
Standard at 49 to Pro at 99 on day 15 of 30 is 25.00. A further upgrade in the same period is
charged from the price before it. Into a longer rhythm it is the new period in full, less the unused
rest of the period it replaces, at the price in force just before the change: 990 − 24.50 = 965.50.
That is never below nothing, and the renewals run on from the new period's end. A contract written
again at the same price adds nothing, and nothing is paid out (`SC-PRIC-109`).

_Source:_ #318

### SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs

🟢 💰 A plan period of its own that opens inside one already charged — an upgrade into a longer rhythm
(`SC-CHG-021`), or a return while the period already charged still runs (`SC-CANC-039`) — is
charged its price less the unused rest of that period from the moment it opens, never below nothing
(`SC-PRIC-109`). The rest is set off once: the period it replaces ends there, and every period after
the new one is charged its price, whatever rhythm either runs in. The rest is taken at what the
period still costs: net of its discounts, of what the cancellation of its invoice took back, and of
what an end at once already credited of it (`SC-PRIC-075`); the credit of an end at once takes its
rest the same way. The rest of an add-on that ended with the subscription is not set off against the
plan.

Where it stops: the rest is counted from the moment the new period opens, not from an end before
it, and what it is worth beyond the new period's price is neither carried to a later period nor
paid out.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-takes-back-the-rest-set-off.test.js`
    - a month set off against a year and then cancelled: the year asks the difference
        - upgraded, then cancelled: ${name}
        - cancelled, then upgraded, comes to the same: ${name}
        - the entry is the year’s: its contract, its line, its period
        - owed at 29, then its replacement owed at nothing: 10, then the 14.50 left
        - a reduction on its own invoice moves first, and the rest by what April costs then
- `packages/nest/tests/a-cancellation-takes-back-the-rest.test.js`
    - a month ended at once and then cancelled: the rest credited falls with it
        - ended, then cancelled: ${name}
        - cancelled, then ended, comes to the same: ${name}
        - every charge still owed, only the address corrected: nothing is taken back
        - a cent less owed on the last day of the month moves no rest: nothing is written
        - the entry stands under the credit’s contract line and names the invoice and the credit
- `packages/nest/tests/a-month-counts-to-where-it-ended.test.js`
    - April charged with a reduction from the 20th, owed at 15, and a year from the 10th
        - reduced by ${reducedBy}; cancelled first: the 10.50 left are quoted and set off at once
        - reduced by ${reducedBy}; the year first comes to the same
- `packages/nest/tests/a-period-is-set-off-once.test.js`
    - a return while the period it paid for still runs sets off its rest
        - back the same day on a dearer plan: the month less the whole of the one paid, as AHP met
          it
        - back the same day on a newer version of the same plan: 59 − 49
        - ended on 5 October and back on 15 October: the rest counts from the return
        - back on a year after a month: the year less the month’s rest, and the next year in full
        - an add-on that ended with the plan is not set off: only the plan’s rest is
    - the rest set off is what the period still costs
        - a code that took 9.80 off the month: 39.20 of it is set off, not 49
        - a month whose invoice was cancelled in full sets nothing off
        - a month whose invoice was cancelled in part sets off what is left of it
        - a rest the end at once already credited is not set off a second time
        - an end at once credits the rest the same way: nothing of a month whose invoice was
          cancelled
        - an end at once credits what is left of a month whose invoice was cancelled in part
        - a month still unpaid stays its own invoice: the return’s holds none of it
        - a month nobody charged before the end is charged first, on its own invoice, and its rest
          set off
        - a month ended in its first moment, before anything charged it, sets nothing off
    - a month cancelled with the code on its invoice: the code shrinks with it, and counts once
        - cancelled in full: a return sets nothing off
        - cancelled to 29: a return sets off the 23.20 the month still costs
        - cancelled in full: an end at once halfway through credits nothing
        - cancelled to 29: an end at once halfway through credits 15 of 31 days of the 23.20
    - the rest at its edges
        - back in the last moment of the paid month: no whole day is left, and nothing is set off
        - back twelve hours before its end: half a day counts as one, 49 × 1/31
        - back a moment later: less than half a day counts as none
        - back in the first moment after the period: it follows on, and nothing is set off
        - the month the clocks go back in still counts the days of the calendar
    - a journal the application feeds itself is derived by the same rule
        - a month after a year: the year’s rest once, and every month after it in full
        - a rest worth more than the new month makes it cost nothing, and the excess is not carried
        - a rest worth exactly the new month makes it cost nothing
        - a month an earlier derivation set the year off against a second time stays, and the months
          after it are charged in full
    - an upgrade into a year sets off the rest of the month at what it cost, as its preview said
        - a month a code took 9.80 off: the preview and the account both set off 19.60, not 24.50
        - the month’s invoice cancelled to 29, the code with it: half of the 23.20 is set off, in
          the preview and the account
        - a change inside the month whose invoice was cancelled: its rest is set off less its
          correction, once
        - a month at its full price: 24.50 of it, in the preview and the account alike
    - a month a withdrawal reduced sets off its rest as the change leaves it
        - April reduced in full, a year at 490 from 16 April: 465.50 and the 24.50 of the reduction
          the change gives back, 490 in all
    - an upgrade into a year sets off a month a withdrawal reduced as it quotes it
        - ${name}: 24.50 set off, in the preview and the account
        - with the code that took 9.80 off: 19.60 set off, as without the withdrawal
        - November’s invoice cancelled as well › ${name}, in the preview and the account
    - a return sets off a month a withdrawal reduced as the return leaves it
        - reduced in full: the return costs 32.13, and October with it 59 in all
        - reduced from 10 October, credited before the end: 32.13, the five days without the feature
          stay reduced
        - reduced from 10 October and credited by no run before the return: it credits it first, and
          costs 32.13
        - reduced in full and owed at nothing: the return costs 59, and nothing else
        - reduced in full and owed at 29: 29 × 17/31 given back and set off, 59 in all
        - reduced in full and ended under the withdrawal, its rest credited at the end: the return
          costs 59, October nothing
        - reduced from 5 October and ended under the withdrawal: the return costs 59, October its
          eleven days less seven reduced
- `packages/nest/tests/a-plan-change-is-charged.test.js`
    - a discount and a plan change
        - into a longer rhythm, a month a code took 9.80 off sets off its rest at what it cost
        - a new period an earlier derivation set the list price off against stays, and the year
          after it is charged in full

<!-- END proof -->

### SC-PRIC-120 — A tenant coming back reads what its first invoice asks, to the cent

🔵 _(Superseded on 2026-12-28 by `SC-PRIC-152`.)_ 💰
What a tenant whose subscription ended is shown before it takes out a new one (`SC-CANC-039`)
names what its first invoice asks, net: the price, less the unused rest of a period charged before
that the new one opens inside (`SC-PRIC-116`). Beside it stand that rest, the days of the period it
is of and how many of them are left, so a customer reads 32.13 and why, not 59.00, before an invoice
of 32.13. It is worked out by the derivation that writes the charge, over the account as it stands:
a month nobody charged yet is counted as charged first (`SC-PRIC-148`), and one whose invoice was
cancelled at what it still costs. A checkout offer read for such a tenant names the same beside its
add-ons. Where the installation keeps no account, or a reason stands against the plan chosen, no
amount is named.

A return confirmed on a page that showed another amount than the one due by then, or none where one
is due, is refused with nothing written, and the refusal carries what is due now. That is checked
again under the lock the return holds, and what was compared is charged under it too: the
cancellation of the earlier invoice is either seen there or waits until the return is charged, and
then takes back what was set off (`SC-PRIC-136`). Where the charge cannot be written, nothing of the
return is.

What the return moves at the same moment on the contract that ended — what a feature withdrawal took
off the days it no longer reduces is owed again — is on that contract's own invoice. It is named
beside the amount with its sign, in the terms and in the offer, and the two together are everything
booked at the return.

Where it stops: what was owed before the return, charged already or not, is an invoice of its own, in
neither amount and not named. An offer counts its first period from the moment its contract takes
effect, in the installation's calendar; an application that opens another window charges that one. A
page that does not say what it showed is not compared, and the conclusion of an offer is told no
amount to compare. Compared is the amount of the first invoice, not the one named beside it.

_Source:_ #339 (decided 2026-12-20)

### SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it

🟢 💰 What a tenant whose subscription ended is shown before it takes out a new one (`SC-CANC-039`)
names what its first invoice asks, net: the price, less the unused rest of a period charged before
that the new one opens inside (`SC-PRIC-116`). Beside it stand that rest, the days of the period it
is of and how many of them are left, so a customer reads 32.13 and why, not 59.00, before an invoice
of 32.13. It is worked out by the derivation that writes the charge, over the account as it stands:
a month nobody charged yet is counted as charged first (`SC-PRIC-148`), and one whose invoice was
cancelled at what it still costs. A checkout offer read for such a tenant names the same beside its
add-ons. Where the installation keeps no account, or a reason stands against the plan chosen, no
amount is named.

What the return charges first of the time before its end is named beside that amount and not in it:
the sum, net, the days it covers, and that it is an invoice of its own. With October charged,
November opened by no renewal and an end on 1 December, a tenant back on the 5th at 59.00 a month
reads 59.00 and beside it 49.00 for November, and the return charges exactly these two. An offer
names the same sum. Where nothing of that time is left to charge, nothing is named.

A return confirmed on a page that showed another amount than the one due by then, or none where one
is due, is refused with nothing written, and the refusal carries what is due now. That is checked
again under the lock the return holds, and what was compared is charged under it too: the
cancellation of the earlier invoice is either seen there or waits until the return is charged, and
then takes back what was set off (`SC-PRIC-136`). Where the charge cannot be written, nothing of the
return is.

A plan change that was due before the end and that no run has made yet is made as the return is
confirmed, and charges the time from its date on at its price (`SC-CHG-051`). Until then the terms
name that time at the price before it: 99.00 for December, where the plan had changed to 49.00.
Where making it alters that amount or its days, the return is refused with nothing written but the
change and its charges. The tenant reads that the change was made and that the time from its date on
is charged at its price, and confirms the terms that hold now.

What the return moves at the same moment on the contract that ended — what a feature withdrawal took
off the days it no longer reduces is owed again — is on that contract's own invoice. It is named
beside the amount with its sign, in the terms and in the offer, and with what is charged first the
three together are everything the return writes to the account.

Where it stops: what was charged before the return, paid or not, is not named, and what a change
made as above has charged is said without its sum, which its invoice names. An offer counts its
first period from the moment its contract takes effect, in the installation's calendar; an
application that opens another window charges that one. A page that does not say what it showed is
not compared, and the conclusion of an offer is told no amount to compare: read while such a change
is not made, it names the time from its date on at the price before it, and concluding it charges
that time at the price of the change, or not at all on a transaction of the application's own
(`SC-CHG-051`). Such a change aside, compared is the amount of the first invoice, not those named
beside it.

_Source:_ #339 (decided 2026-12-28)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-cancellation-beside-a-run.integration.test.js`
    - a cancellation and a return take turns, against PostgreSQL
        - the return first: the cancellation waits, and takes back what the return set off
        - the cancellation first: the return waits, and compares and charges what is due then
- `packages/adapter-prisma/tests/integration/a-cancellation-beside-a-run.integration.test.js`
    - a cancellation and a return take turns, against PostgreSQL
        - the return first: the cancellation waits, and takes back what the return set off
        - the cancellation first: the return waits, and compares and charges what is due then
- `packages/nest/tests/a-cancellation-and-a-run-take-turns.test.js`
    - a cancellation and a return take turns
        - the return first: the cancellation waits, and takes back what the return set off
        - the cancellation first: the return waits, and compares and charges what is due then
- `packages/nest/tests/a-read-only-tenant-may-come-back.test.js`
    - the amount due the route reads from the body
        - is compared with what is due now, and a page that showed another is refused
        - that the page showed none is kept as that, and is not the same as saying nothing
        - nothing due and cents are amounts
        - ${what} is refused
- `packages/nest/tests/a-return-before-a-late-renewal-charges-the-time-between.test.js`
    - a return after an end the renewal job had not caught up with
        - ${what}, ${rhythm}, ${ran}: ${price} less ${rest}
        - with an add-on beside the plan: the amount of the time before is both of theirs
        - the route names the days of the time before beside its moments
        - on a lower plan while that month runs, ${ran}: it waits for the month to end
- `packages/nest/tests/a-return-makes-the-change-that-was-due-first.test.js`
    - a return beside a change that is due
        - looked at while December still cost 99: refused with nothing of the return written, and
          the page is asked again
        - a page that does not say what it showed is not compared, and December costs the price of
          the change
- `packages/nest/tests/a-return-names-what-it-sets-off.test.js`
    - a tenant coming back is shown what its first invoice asks
        - back the same day on a dearer plan: the month less the whole of the one paid
        - back on 15 October: the rest counts from the return, and the period it is of is named
        - back after the period: the whole price, and nothing set off
        - back ${moment}: ${due}
        - back on a year after a month: the year less the month’s rest
        - back on the same plan, sold in a newer version since: 59 less 49
        - an add-on that ended with the plan: only the plan’s rest is set off
        - a month a code took 9.80 off: 39.20 of it is set off
        - a month whose invoice was cancelled in full: nothing is left of it to set off
        - a month whose invoice was cancelled in part: what is left of it
        - a month cancelled in part with the code on its invoice: the code shrinks with it
        - a rest the end at once credited already: nothing is set off a second time
        - a month still unpaid stays its own invoice, and is none of the amount shown
        - a month nobody charged before the end: charged first, and set off as shown
        - back by the year after a month under a code: nothing is left of the code for it
        - a month a withdrawal reduced ${what}: what it took off the days left is owed again, and
          said
        - looking writes nothing, whatever is still to charge
        - a month ended in its first moment, before anything charged it: nothing is set off
        - a held pilot back after its deletion day, its year still running: the year’s rest
    - where a return names no amount due
        - an installation that keeps no account: no figure, rather than the price as one
        - a plan that something stands in the way of: neither price nor amount
    - the gross a tenant coming back is shown
        - is the gross of the invoice the return is charged on: 32.13 at 19 % is 38.23
    - the days of the period a return sets off, as the route names them
        - stand beside its moments, as those of the new period do
        - are none where nothing is set off
    - a return confirmed at the amount its page showed
        - goes through while it is still what the first invoice asks
        - over midnight, another day used up: refused with what is due now, nothing written
        - a month still to charge stays uncharged where the amount shown is refused
        - a page that showed no amount where one is due is refused; one that says nothing is not
        - where the installation keeps no account, no amount is what applies
        - the old month cancelled while it waits for the lock: refused there, and undone
        - the old month cancelled once the amount was checked: it waits until the return is charged
        - the old month being cancelled first: the return waits, and is refused with what is due
          then
        - where its charge cannot be written the return is undone, and goes through when asked again
- `packages/nest/tests/an-offer-names-what-it-sets-off.test.js`
    - an offer read by a tenant that ended inside a period charged
        - ${what}: due ${due}, as its first invoice asks
        - names beside it what a withdrawal took off the days left, owed again on the old contract
        - moves nothing on the old contract where nothing was reduced
        - names the period the rest is of, with its days
        - a rest that leaves less than a code takes off: nothing is due, and never less
        - an add-on’s own promotion comes off the add-on all the same
        - a contract that begins when the period has ended sets nothing off
        - a window the application ends sooner changes nothing: the price is the period’s, whatever
          its length
    - an offer read by a tenant whose last month no renewal opened
        - ${what}, concluded on ${on}: due ${due}, as its first invoice asks, and the month is
          charged
    - a first conclusion, with no period charged before it, is due as the offer says
    - an offer names nothing of the time before where all of it is charged
- `packages/ui-vue/tests/a-tenant-comes-back-from-its-page.test.js`
    - taking the return out
        - sends the amount the preview named as due, or that it named none, and nothing where it
          states none
- `packages/ui-vue-tenant/tests/component/a-return-names-what-it-sets-off.test.ts`
    - before confirming, a tenant coming back inside a period charged reads
        - the price, the rest set off with its days, what is due today, and that with its tax
        - the same in German
        - that it pays nothing today, and what of the rest lapses, where the rest is more than the
          price
        - the same in German
        - that it pays nothing today and nothing of a loss, where the rest is the price to the cent
        - the whole price as due today, and nothing set off, where no period charged runs
        - 0 as due today on a plan that costs nothing, and no rest that would cover it
        - what is due today without a gross, where the server names none
    - what the return settles on the contract that ended is said beside the amount due
        - ${name}: with its sign in words, and the amount due unchanged
        - nothing is said of ${earlierContractNet}
    - what nobody charged of the time before the return is said beside the amount due
        - with its days and as an invoice of its own, the amount due unchanged (${locale})
        - is not said where ${what}
        - a change due before the end made first: says so, where the first invoice asks the same
    - confirming holds the server to the amount shown
        - it sends what is due, net, and 0 where nothing is
        - it sends that no amount was shown, where the installation keeps no account
        - another amount by then: says so, shows the new one, and asks to confirm that
    - a server that names no amount due
        - from before the fields: the price and the dates alone, and nothing sent of an amount
        - from an installation that keeps no account: the price, and no figure as due

<!-- END proof -->

### SC-PRIC-121 — No return to a lower plan or a shorter rhythm inside a period charged

🟢 💰 While the period a tenant was last charged for still runs and a rest of it still costs something,
a tenant whose subscription ended takes out the same plan or a higher one, in the same rhythm or a
longer one. A lower plan or a shorter rhythm waits for that period to end, as a plan change to it
waits for the end of the term (`SC-CHG-005`): a year at the dearer plan is sat out, and no rest
beyond the cheaper price is lost on the way. What is lower and what is shorter is the plan change's
own answer. The terms of coming back name the refusal among what stands in the way, the return and
the conclusion of a checkout offer are refused with the same code before anything is written and
again under the lock, and an offer read for that tenant is refused as its conclusion would be. Each
names the first day on which every plan is open again. Before the period's last moment has passed
the answer is no; with the next one every plan is open, at its price.

No plan waits where the tenant cannot take the plan of that period out again in its rhythm: the plan
is no longer sold, not in that rhythm, or under a contract of its own alone. It would otherwise have
no way back before the period ends. A newer version of the plan is the same plan. The rest is set off
as ever, and what it leaves over the new price is lost (`SC-PRIC-116`), which the terms name before
the tenant confirms. What is sold is asked as the return asks it of the plan chosen, and again under
the lock, so a plan back on sale by then is waited for again.

Where nothing is left to sit out, no plan waits either: the invoice of the period was cancelled in
full, its rest was credited as the subscription ended (`SC-PRIC-075`), or the period cost nothing.
An invoice still unpaid changes nothing, since it is owed.

_Source:_ #339 (decided 2026-12-20)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-return-waits-for-a-charged-period.test.js`
    - a return on a lower plan or in a shorter rhythm inside a period charged
        - ${what} waits for the period to end
        - ${what} goes through at once
        - in the last moment of the period it waits still
        - in the first moment after it every plan is open again, at its price
        - a period that ends in the afternoon names the day after, free at any hour
        - moved up inside its month: the plan it left waits, the one it moved to does not
        - the operator acting as the tenant reads the same answer, and takes nothing out
    - a period nothing is left to sit out of
        - its invoice cancelled in full: any plan, at its price
        - its invoice cancelled in part, a rest of it still costs: the lower plan waits
        - its rest credited as it ended: any plan
        - charged nothing: any plan
        - never charged though it was owed: it is charged first, so the lower plan waits
        - an add-on’s rest alone holds nobody: the plan’s month was cancelled
    - a tenant that cannot take its own plan again in its rhythm waits with no other
        - ${what}: ${due} is due, ${rest} of the period set off
        - what is left of the rest lapses: named before, and no later month is less for it
        - a year’s rest is set off once: from the second month on, the whole price
        - ${what}: it can take its own again, so the lower plan waits
        - its plan on sale again before it confirms: the lower plan waits again
        - its plan on sale again while it waits for the lock: refused there, and undone
    - a return refused once it holds the lock
        - the period read there runs, whatever was read before: refused, and undone
- `packages/nest/tests/an-offer-names-what-it-sets-off.test.js`
    - an offer of a lower plan or a shorter rhythm inside a period charged
        - is refused where it is read and where it is concluded, nothing written
        - in the last moment of the period still; in the first after it, it is concluded
        - concluded now for the day the period ends: nothing is begun inside it
        - goes through once the month’s invoice was cancelled in full
        - goes through where the plan it left is off sale: nothing due, the rest beyond its price
          lapses
        - is refused again once the plan it left is back on sale before it is concluded
        - is refused under the lock where the period shows only there, and undone
- `packages/ui-vue-tenant/tests/component/a-return-names-what-it-sets-off.test.ts`
    - a plan that has to wait for the period charged to end
        - is said with the day it is open from, names nothing due, and cannot be confirmed
        - the same in German
        - gives way to the terms of a plan that does not, once that one is chosen
        - found only on confirming: says so with the day, and shows the plan as it stands now

<!-- END proof -->

### SC-PRIC-117 — An immediate upgrade is charged as it was quoted, less the rest of what it replaces

🟢 💰 The account records what the plan change quoted (`SC-CHG-020`, `SC-CHG-021`), derived from
the contract and the window the change leaves behind. In the same rhythm it is the difference for
what is left of the period, beside the period's own charge: Standard at 49 to Pro at 99 on day 15
of 30 is 25.00. A further upgrade in the same period is charged from the price before it. Into a
longer rhythm it is the new period in full, less the unused rest of the period it replaces at what
that period still costs (`SC-PRIC-116`): 990 − 24.50 = 965.50, or 990 − 19.60 = 970.40 where a code
took 9.80 off that month, and the preview quotes the same. That is never below nothing, and the
renewals run on from the new period's end. A contract written again at the same price adds
nothing, and nothing is paid out (`SC-PRIC-109`).

_Source:_ #318 · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - a plan change after a late renewal
        - to ${cycle}: the preview and the account name the same amount, measured on the month that
          runs
- `packages/nest/tests/a-period-is-set-off-once.test.js`
    - an upgrade into a year sets off the rest of the month at what it cost, as its preview said
        - a month a code took 9.80 off: the preview and the account both set off 19.60, not 24.50
        - the month’s invoice cancelled to 29, the code with it: half of the 23.20 is set off, in
          the preview and the account
        - a change inside the month whose invoice was cancelled: its rest is set off less its
          correction, once
        - a month at its full price: 24.50 of it, in the preview and the account alike
    - an upgrade into a year sets off a month a withdrawal reduced as it quotes it
        - ${name}: 24.50 set off, in the preview and the account
        - with the code that took 9.80 off: 19.60 set off, as without the withdrawal
        - November’s invoice cancelled as well › ${name}, in the preview and the account
- `packages/nest/tests/a-plan-change-is-charged.test.js`
    - an immediate upgrade in the same rhythm is charged the difference for the rest of the period
        - Standard 49 to Pro 99 on day 15 of 30 costs 25.00 now, and the next renewal 99
        - a contract written again at the same price adds nothing
        - two upgrades in one period are each charged from the price before them
        - a contract that takes effect as the period starts prices that period, and adds nothing
        - nothing before the upgrade takes effect, and nothing after the subscription has ended
        - a second call writes the difference no second time
    - an immediate upgrade into a longer rhythm is charged the new period less the unused rest
        - Standard 49 a month to Pro 990 a year on day 15 of 30 costs 965.50, and the year after 990
        - the rest is valued at the price in force just before, an upgrade earlier in the month
          included
        - a rest larger than the new period costs nothing, and is never paid out
        - a second call charges the new period no second time
    - a discount and a plan change
        - into a longer rhythm, a month a code took 9.80 off sets off its rest at what it cost
- `packages/nest/tests/an-upgrade-before-the-renewal-costs-what-was-shown.test.js`
    - an upgrade in the same rhythm once the period is over
        - ${when}: ${order}
        - an add-on the plan includes is charged for the new month first and credited its rest
    - a newer version of the plan taken once the period is over
        - ${when}: ${order}
- `packages/nest/tests/an-upgrade-runs-inside-the-paid-period.test.js`
    - an immediate upgrade brings the account up to date
        - once, for the tenant, after the contract that prices the change is written
        - a journal that fails does not undo the upgrade

<!-- END proof -->

### SC-PRIC-124 — A plan change names what it moves on the contract it leaves

🟢 💰 A change that opens a billing period of its own at once (`SC-CHG-021`) moves entries on the
contract it leaves at the same moment: what is left of a discount is taken off the new period there
(`SC-PRIC-132`), and what a feature withdrawal took off the days it no longer reduces is owed again.
They are on that contract's own invoice, so the preview names them beside what the change costs, as
one amount with its sign: that amount, what is due, and less what is credited to the account, are
everything booked at the change. It is worked out by the derivation that writes them.

Where it stops: what the add-ons the change ends give back is in what is due, whichever contract it
is booked under. Nothing is named where nothing is moved, for a change in the same rhythm or one that
waits for the end of the term, for one that stands refused, and where the installation keeps no
account.

_Source:_ #339 (decided 2026-12-20)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-plan-change-names-what-it-moves.test.js`
    - what a change into a longer rhythm moves on the contract it leaves
        - ${what}: named beside the amount due, and with it all the change asks
        - null for ${what}
        - in the same rhythm nothing is moved there, as the change writes it
        - null where the change stands refused, and where no journal keeps the account
        - a month not charged yet is an invoice of its own, and not part of it
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - what a change settles on the contract it leaves is said beside what it costs
        - ${name}: in the preview and above the confirmation, once each
        - ${name}: nothing is said of it

<!-- END proof -->

### SC-PRIC-060 — A discount keeps to its rhythm, and what is left of it moves to the new period

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-132`.)_ 💰 A discount is charged on whole periods of the
rhythm it was agreed in (`SC-PRIC-130`). The difference a same-rhythm upgrade adds carries none.
When the rhythm changes, the discount's remainder is taken off the new period: what it would still
have taken off the periods of its rhythm that start at or after the change, but no more than the new
period costs. At 20 % for three months, which is 9.80 a month, a move to yearly during the first
month takes 19.60 off the year. A discount agreed with the change itself treats the new period as
its first.

_Source:_ #318

### SC-PRIC-132 — A discount keeps to its rhythm, and what is left of it stays with what it is on

🟢 💰 A discount is charged on periods of the rhythm it was agreed in (`SC-PRIC-138`). The
difference a same-rhythm upgrade adds carries none. When the plan changes between monthly and
yearly, what is left of the discount on the plan is taken off its new period, once: what it would
still have taken off the periods of its rhythm that start at or after the change, but no more than
the new period costs. At 20 % for three months, which is 9.80 a month, a move to yearly during the
first month takes 19.60 off the year. A discount agreed with the change itself treats the new period
as its first.

What is left of a promotion on an add-on stays with the add-on. One that keeps its months beside the
plan's new year keeps the promotion in each of them, and the promotion ends with it: nothing is paid
ahead for an add-on that may be gone by then. One that changes its rhythm as well takes what is left
off its own first charge in the new rhythm, once: an add-on at 15 with two free months left takes 30
off its year. For each period left that is no more than the add-on cost, and in all no more than the
new charge; what goes beyond it is lost.

Where it stops: what is left of a discount on the plan is counted at the amount agreed, except that
it takes no more than the new period costs, so a code for 20 that took 19 off a plan at 19 counts
for 20 in each month left.

_Source:_ #339 (decided 2026-12-23)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-totals-what-its-period-costs.test.js`
    - a discount by the year in a contract by the month
        - ${what}: the month costs ${costs}
- `packages/nest/tests/a-discount-ends-with-its-agreement.test.js`
    - a contract replaced is no end of its agreement
        - a change scheduled for the end of the period, or a newer version: the code runs on
        - an offer concluded while the subscription runs: the code runs on beside it
        - an end taken back before its day: the code runs on
        - a year begun before an end that is already set: what is left of the code is taken off it
- `packages/nest/tests/a-discount-goes-with-what-it-is-on.test.js`
    - what is left of a promotion on an add-on, the rhythm changed
        - stays with an add-on that keeps its months beside a year of the plan
        - ends with an add-on that ends: nothing was paid ahead for it
        - comes off the first year of an add-on that follows the plan, and comes back with it
        - is what each month left costs, where the promotion is worth more than the add-on
        - is what each month left costs, where the add-on costs less by then
        - is taken once: the add-on ended after it, and booked again
        - is taken once: the add-on turns yearly beside the plan’s months, and back
        - runs its months out where the plan turns yearly and back, whose own is over
        - is there for an add-on booked after the plan turned yearly
    - the second month asks what is owed of each item as well, however long the discounts run
- `packages/nest/tests/a-discount-takes-no-more-than-it-is-on.test.js`
    - what is left of a discount as the plan turns yearly
        - beside ${what}: the plan’s own off its year
        - the plan’s counts at the amount agreed, where the plan cost less than that a month
    - what is left of a yearly promotion on an add-on as the plan turns monthly
        - in the trial: the add-on’s first month is free
        - after a year of two, beside ${what}
- `packages/nest/tests/a-new-discount-beside-a-running-code-comes-off.test.js`
    - what follows from the month it comes off in
        - the plan turns yearly in June: the year takes what is left of both
- `packages/nest/tests/a-plan-change-is-charged.test.js`
    - a discount and a plan change
        - the difference carries none; the discount runs on the whole periods for its duration
        - an upgrade offer with its own code mid-period: the difference now, the code from the next
          period
        - into a longer rhythm, the months left of a code are taken off the new period
        - into a longer rhythm, a month a code took 9.80 off sets off its rest at what it cost
        - a new period an earlier derivation set the list price off against stays, and the year
          after it is charged in full
        - the billing periods left are carried, and a one-off code that was used carries nothing
        - what is carried takes no more off than the new period costs
        - a code concluded with the change takes the new period as its first
        - a discount carried into a longer rhythm does not come back when the rhythm returns
        - a return to monthly takes what is left of a yearly discount off the first month, once
        - a monthly discount whose rhythm changed in the trial moves whole to the first yearly
          period, and not again
        - a discount from the old rhythm takes nothing off the yearly renewals after the change

<!-- END proof -->

### SC-PRIC-123 — A discount ends with the agreement it was made in

🟢 💰 A discount belongs to the agreement it was made in: the contract that records it, and the
contracts that replace that one while the subscription runs — another plan, a newer version, an
add-on booked, an offer taken, an end taken back before its day. A subscription started again after
it ended, by a return or a checkout offer, is under an agreement of its own and takes nothing of the
earlier one's discounts: not on its new periods, even where they begin at the moment the old one
ended and fall on its days, and not what was left of them on a longer rhythm. The remainder
`SC-PRIC-132` moves to a new period is moved within one agreement. A discount the new agreement
names itself applies from its first period, the same code again included.

A change of plan made late prices from its date (`SC-CHG-040`, `SC-SUB-055`) and leaves each
discount in the agreement it was made in. With a code for 10 a month, a contract that ran out on 10
December and the next one from 5 February, a plan at 99 from 1 December costs 89 for December and 99
for February, whenever the change is made; and a code agreed in February takes nothing off December.
Nor does one redeemed on 8 or 12 December, where the change is made only once that contract has
ended: the next contract records it, and its months count from there.

Where it stops: what was booked before is left as it was written, and nothing is booked against it.
And within one agreement, a code first recorded between the date of a change and the run that makes
it late counts from that date, as it would had the contract of the change recorded it. A code
redeemed before that date that no contract records yet is in the first one written after
(`SC-PROMO-033`). Where that is the next contract after a time without one, since the change is made
only later, the code counts from there and takes nothing off the period of the date.

_Source:_ #339 (decided 2026-12-20)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-discount-ends-with-its-agreement.test.js`
    - a subscription started again after its contract ended
        - at the very moment the old one ended: none of the code, then or later
        - by the year: what is left of the code is not taken off it
        - after the contract was written again meanwhile: the last one’s end is the end
        - under the same code again: the new agreement’s own, from its first period
        - a discount booked after the end stays as it was written, and nothing is booked against it
    - a contract replaced is no end of its agreement
        - a change scheduled for the end of the period, or a newer version: the code runs on
        - an offer concluded while the subscription runs: the code runs on beside it
        - an end taken back before its day: the code runs on
        - a year begun before an end that is already set: what is left of the code is taken off it
    - a plan changed in the middle of the month leaves a discount the months agreed
        - ${what}: November, December and January, and none after
- `packages/nest/tests/a-late-step-leaves-each-discount-in-its-agreement.test.js`
    - a discount beside a step made late
        - ${agreed}: ${due}, made ${made}
        - a change that took effect after the code had ended is charged whole: made ${made}
        - a code the contract of the step is the first to record counts from its date: made ${made}
        - a change between two gaps is under the contract that followed it, not under the last with
          its code: made ${made}
        - but in no period of the agreement that ended before
    - a code redeemed around the date of a change they scheduled
        - redeemed after it, ${when}, it runs with the contract from ${day}: made ${made}
        - redeemed after it, beside a code of the contract that ended: made ${made}
        - redeemed before the date, it ends with the contract of 10 December: made ${made}
        - redeemed after it in the agreement that ended with the subscription, it counts from the
          date
        - redeemed before the date, and first recorded by the next contract, it runs with that one
    - what the contracts after a late step name
        - none of the code that ended, ${keepsAnAccount ? 'by the account' : 'where none is kept'}
        - a code for three months for three periods from its own contract, ${keepsAnAccount ? 'by
          the account' : 'where none is kept'}
    - a reduction for a feature withdrawn, beside a step made late
        - ${when}: ${due}, made ${made}
- `packages/nest/tests/a-return-is-not-reduced-for-an-earlier-withdrawal.test.js`
    - a return beside a feature withdrawn before it
        - ${cycle}, ${what}: ${price}
    - a return after a contract that ended as it began
        - ${what}, ${cycle}: ${price}
    - the agreement a reduction belongs to
        - runs on where an end is taken back before its day: April stays reduced
        - is the one that runs on for a contract replaced before it began: April stays reduced
        - is the next one for a contract replaced before it began, and written after one that ended
          there
        - what
- `packages/nest/tests/an-offer-names-what-it-sets-off.test.js`
    - an offer of a tenant whose contract ended with months of its code left
        - ${what}: 59, and 59 at each renewal, none of the old code
        - with a code of its own: that one, from its first period

<!-- END proof -->

### SC-PRIC-021 — An internal account reference is never shown to a customer as an invoice number

🟡 _(Decided, not yet delivered.)_ Invoice numbering is sequential, unique and legally constrained
per country, and an identifier a customer has already seen on a screen cannot become one later
without confusion.

_Source:_ #214

### SC-PRIC-022 — Every charge of a subscription is invoiced once, on that subscription's invoice

🔵 _(Superseded on 2026-10-21 by `SC-PRIC-096`.)_ 💰 Charges are invoiced when they arise: the
charges a billing period opens with together, and a charge that arises later in the period, such as
a bundle booked mid-period (`SC-BUN-003`) or the difference of an immediate upgrade (`SC-CHG-020`),
on an invoice of its own rather than added to one already issued. A charge correcting one on a
cancelled invoice is the exception: it goes on that invoice's replacement (`SC-PRIC-091`). A billing
period whose charges are all zero is the other: it issues no invoice (`SC-PRIC-048`). Once means on
one invoice that stands: a cancelled invoice and the replacement that follows it (`SC-PRIC-091`) are
not two. Each charge carries its period (`SC-AUD-011`). A subscription belongs to one tenant, so an
invoice stays inside the tenant it was for and what a tenant downloads never shows another tenant's
charges.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-096 — Every charge is invoiced once, a counter-entry by the cancellation that wrote it

🔵 _(Superseded on 2026-11-03 by `SC-PRIC-097`.)_ 💰 Charges are invoiced when they arise: the
charges a billing
period opens with together, and a charge that arises later in the period, such as a bundle booked
mid-period (`SC-BUN-003`) or the difference of an immediate upgrade (`SC-CHG-020`), on an invoice of
its own rather than added to one already issued. A counter-entry is the exception: the cancellation
that wrote it invoices it, on that invoice's replacement where the charge it corrects is still owed
in part, and on no invoice where that charge is owed no more, as the charge then stands on none
either (`SC-PRIC-095`); the invoice run never invoices one. A billing period whose charges are all
zero is the other: it issues no invoice (`SC-PRIC-048`). Once means on one invoice that stands: a
cancelled invoice and the replacement that follows it (`SC-PRIC-095`) are not two. Each charge
carries its period (`SC-AUD-011`). A subscription belongs to one tenant, so an invoice stays inside
the tenant it was for and what a tenant downloads never shows another tenant's charges.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #334

### SC-PRIC-023 — Invoice numbers have no gaps within an installation, and a prefix sets it apart

🔵 _(Superseded on 2026-10-07 by `SC-PRIC-072`.)_
💰 The number is assigned in the transaction that writes the
invoice, so an issue that fails leaves no gap, and only after the tax adapter has accepted the
invoice's content (`SC-PRIC-027`), so a refusal leaves no number behind. The prefix is named in
`config/saas.yaml`, and two applications run by one issuer stay apart as long as each names its own.
The law asks for a unique, sequential number; the gapless range spares an audit the question of a
missing one.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-024 — An installation's invoice number prefix cannot change once an invoice exists

🟢 💰 Otherwise a number issued before the change and one issued
after it no longer read as one range.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/invoices-start-only-as-configured.test.js`
    - the prefix of the invoice numbers
        - may be anything while no invoice exists
        - is the one the issued invoices carry, and the start goes on
        - refuses the start where it is another, naming the one in use
        - refuses it where invoices carry two, even if one of them is the configured one

<!-- END proof -->

### SC-PRIC-025 — An issued invoice is never edited; a cancellation invoice corrects it

🔵 _(Superseded on 2026-10-20 by `SC-PRIC-091`.)_ 💰 An invoice is cancelled only once its document
is archived (`SC-PRIC-033`), so a cancellation never corrects a document the subscriber could not
have received. The cancellation invoice cancels the whole invoice, names it and the reason given
for it (`SC-ADM-020`), and carries the issuer and the subscriber of that invoice rather than
whatever `config/saas.yaml` or the subscriber's record names by then, so an invoice stays
correctable after either has changed. Where some or all of the charges it covered are still owed,
a replacement invoice for exactly those, and for any charge written to correct one of the
cancelled invoice's charges (`SC-PRIC-020`), follows under a new number, names the invoice it
replaces, and each of its lines names the line it replaces (`SC-AUD-013`). The replacement
carries both parties of the invoice it replaces, the issuer and the subscriber, rather than
whatever `config/saas.yaml` or the subscriber's record names by then: the charges are owed
between the parties of their contract, and the subscriber's record may have kept only what its
documents need (`SC-PRIV-013`). Where a party detail on the cancelled invoice was wrong, such as
the billing address, the name or a tax identifier, the operator records the corrected detail with
the cancellation and its reason, and the replacement carries it; a correction of the issuer
declared in `config/saas.yaml` (`SC-PRIC-026`) or of the subscriber's legal identity
(`SC-SUB-017`) applies as well. A correcting charge names the charge it corrects and goes on the
replacement rather than on an invoice of its own, so what was paid settles it like the others.
Those charges are then on the replacement, the cancelled invoice no longer counts for them
(`SC-PRIC-022`), and a charge no longer owed is on no invoice that stands. What a payment for the
cancelled invoice settles moves with the charges, whether it was paid before the cancellation or
confirmed by the gateway after it: it is applied to the replacement as a new entry rather than
collected again, and where there is no replacement, or the payment exceeds it, the rest is a
credit on the subscriber's account for the operator to refund (`SC-PRIC-083`). A collection for
the cancelled invoice not yet submitted to the gateway is not submitted, and no invoice of its
chain is collected while one already submitted for any of them is unresolved (`SC-PRIC-036`).
Where several payments settled the cancelled invoice, they settle the replacement in the order
they were confirmed, the oldest first, and what remains of the most recent ones becomes the
credit; each payment's share is recorded, so a later reversal takes back exactly that payment's
part (`SC-PRIC-084`). The cancellation invoice, its replacement and the movement of what was paid
onto the replacement or into a credit are written in one transaction, so an interruption leaves
all of them or none, and it takes its turn with everything else that changes the invoice
(`SC-PRIC-036`), so an invoice is cancelled once and a payment event that commits after the
cancellation settles the replacement or the credit rather than the cancelled invoice; archiving
each invoice then follows `SC-PRIC-033`.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-091 — An issued invoice is never edited; a cancellation invoice corrects it

🔵 _(Superseded on 2026-10-21 by `SC-PRIC-095`.)_ 💰 An invoice is cancelled only once its document
is archived (`SC-PRIC-033`), so a cancellation never corrects a document the subscriber could not
have received. The cancellation invoice cancels the whole invoice, names it and the reason given for
it (`SC-ADM-020`), and carries the issuer and the subscriber of that invoice rather than whatever
`config/saas.yaml` or the subscriber's record names by then, so an invoice stays correctable after
either has changed. Where some or all of the charges it covered are still owed, a replacement
invoice for exactly those, and for any charge written to correct one of the cancelled invoice's
charges (`SC-PRIC-020`), follows under a new number, names the invoice it replaces, and each of its
lines names the line it replaces (`SC-AUD-013`). The replacement names the parties of the invoice it
replaces, the legal entity it named as the issuer and the subscriber, rather than whichever entity
`config/saas.yaml` or whatever the subscriber's record names by then: the charges are owed between
the parties of their contract, and the subscriber's record may have kept only what its documents
need (`SC-PRIV-013`). It is a business letter of its own issue date, though: while
`config/saas.yaml` names that same entity, the replacement carries the address, the contact details
and the footer lines the file names for it on that day (`SC-PRIC-092`, `SC-PRIC-093`), so the
account to pay into and the managing directors are those of the day it is sent; the cancellation
invoice keeps everything of the invoice it cancels. Where a party detail on the cancelled invoice
was wrong, such as the billing address, the name or a tax identifier, the operator records the
corrected detail with the cancellation and its reason, and the replacement carries it; a correction
of the issuer declared in `config/saas.yaml` (`SC-PRIC-092`) or of the subscriber's legal identity
(`SC-SUB-017`) applies as well. A correcting charge names the charge it corrects and goes on the
replacement rather than on an invoice of its own, so what was paid settles it like the others. Those
charges are then on the replacement, the cancelled invoice no longer counts for them
(`SC-PRIC-022`), and a charge no longer owed is on no invoice that stands. What a payment for the
cancelled invoice settles moves with the charges, whether it was paid before the cancellation or
confirmed by the gateway after it: it is applied to the replacement as a new entry rather than
collected again, and where there is no replacement, or the payment exceeds it, the rest is a credit
on the subscriber's account for the operator to refund (`SC-PRIC-083`). A collection for the
cancelled invoice not yet submitted to the gateway is not submitted, and no invoice of its chain is
collected while one already submitted for any of them is unresolved (`SC-PRIC-036`). Where several
payments settled the cancelled invoice, they settle the replacement in the order they were
confirmed, the oldest first, and what remains of the most recent ones becomes the credit; each
payment's share is recorded, so a later reversal takes back exactly that payment's part
(`SC-PRIC-084`). The cancellation invoice, its replacement and the movement of what was paid onto
the replacement or into a credit are written in one transaction, so an interruption leaves all of
them or none, and it takes its turn with everything else that changes the invoice (`SC-PRIC-036`),
so an invoice is cancelled once and a payment event that commits after the cancellation settles the
replacement or the credit rather than the cancelled invoice; archiving each invoice then follows
`SC-PRIC-033`.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #334
(decided 2026-10-20)

### SC-PRIC-095 — An issued invoice is never edited; its cancellation corrects what was not owed

🔵 _(Superseded on 2026-12-15 by `SC-PRIC-118`.)_ 💰 An invoice is cancelled only once its document
is archived (`SC-PRIC-033`), so a cancellation never corrects a document the subscriber could not
have received. The cancellation invoice cancels the whole invoice, names it and the reason given for
it (`SC-ADM-020`), and carries the issuer and the subscriber of that invoice rather than whatever
`config/saas.yaml` or the subscriber's record names by then, so an invoice stays correctable after
either has changed. The operator may say which lines of the cancelled invoice are not owed, or owed
at a lower amount: a line whose charge asks for something — not a discount, a credit or a
correction —, owed at least nothing and below what it stands at, its charge with every correction
of it written along the chain, so the corrections of one charge never take it below nothing. Each
such line moves to what is owed of it by a counter-entry that names the charge, the cancelled
invoice and the reason (`SC-PRIC-020`), and each discount that reduced it moves in the share it fell
— a held add-on price, and a feature withdrawal's reduction of a booking, with that booking's
charges of its period, every other discount with the plan's —, to the cent, the remainder its own,
so no discount stays standing on what is no longer asked. Where something is still owed, a
replacement invoice follows under a new number and names the invoice it replaces: every charge
still owed in any part, a counter-entry that lowers it after its line, each line naming the line it
replaces and each counter-entry's line the line on the replacement whose charge it corrects
(`SC-AUD-013`); a charge owed no more, and its counter-entries, stand on no invoice that stands.
Where nothing is owed any more there is no replacement, and a replacement that would ask for less
than nothing is refused. The replacement names the parties of the invoice it replaces, the legal
entity it named as the issuer and the subscriber, rather than whichever entity `config/saas.yaml` or
whatever the subscriber's record names by then: the charges are owed between the parties of their
contract, and the subscriber's record may have kept only what its documents need (`SC-PRIV-028`).
It is a business letter of its own issue date, though: while `config/saas.yaml` names that same
entity, the replacement carries the address, the contact details and the footer lines the file
names for it on that day (`SC-PRIC-092`, `SC-PRIC-093`), so the account to pay into and the
managing directors are those of the day it is sent; the cancellation invoice keeps everything of
the invoice it cancels. Where a party detail on the cancelled invoice was wrong, such as the billing
address, the name or a tax identifier, the operator records the corrected detail with the
cancellation and its reason, and the replacement carries it; a correction of the issuer declared in
`config/saas.yaml` (`SC-PRIC-092`) or of the subscriber's legal identity (`SC-SUB-017`) applies as
well. The charges on the replacement are then invoiced there, so what was paid settles them like
the others, and the cancelled invoice no longer counts for them (`SC-PRIC-097`). What a payment for
the cancelled invoice settles moves with the charges, whether it was paid before the cancellation
or confirmed by the gateway after it: it is applied to the replacement as a new entry rather than
collected again, and where there is no replacement, or the payment exceeds it, the rest is a credit
on the subscriber's account for the operator to refund (`SC-PRIC-083`). A collection for the
cancelled invoice not yet submitted to the gateway is not submitted, and no invoice of its chain is
collected while one already submitted for any of them is unresolved (`SC-PRIC-036`). Where several
payments settled the cancelled invoice, they settle the replacement in the order they were
confirmed, the oldest first, and what remains of the most recent ones becomes the credit; each
payment's share is recorded, so a later reversal takes back exactly that payment's part
(`SC-PRIC-084`). The cancellation invoice, its replacement, its counter-entries and the movement of
what was paid onto the replacement or into a credit are written in one transaction, so an
interruption leaves all of them or none, and it takes its turn with everything else that changes the
invoice (`SC-PRIC-036`), so an invoice is cancelled once and a payment event that commits after the
cancellation settles the replacement or the credit rather than the cancelled invoice; archiving
each invoice then follows `SC-PRIC-033`.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #334

### SC-PRIC-118 — An issued invoice is never edited; a cancellation corrects it, keeping a reduction

🔵 _(Superseded on 2026-12-21 by `SC-PRIC-126`.)_ 💰 An invoice is cancelled only once its document
is archived (`SC-PRIC-033`), so a cancellation never corrects a document the subscriber could not
have received. The cancellation invoice cancels the whole invoice, names it and the reason given for
it (`SC-ADM-020`), and carries the issuer and the subscriber of that invoice rather than whatever
`config/saas.yaml` or the subscriber's record names by then, so an invoice stays correctable after
either has changed. The operator may say which lines of the cancelled invoice are not owed, or owed
at a lower amount: a line whose charge asks for something — not a discount, a credit or a correction
—, owed at least nothing and below what it stands at, its charge with every correction of it written
along the chain, so the corrections of one charge never take it below nothing. Each such line moves
to what is owed of it by a counter-entry that names the charge, the cancelled invoice and the reason
(`SC-PRIC-020`), and each discount that reduced it follows — a held add-on price, and a feature
withdrawal's reduction of a booking, with that booking's charges of its period, every other discount
with the plan's —, so no discount stays standing on what is no longer asked. A discount moves in the
share its charges fell, to the cent, the remainder its own. A feature withdrawal's reduction is an
amount named for the days without the feature (`SC-PRIC-073`), not a share of the price: it keeps
that amount and falls only as far as its charges, after the other discounts on them, no longer cover
it. A month at 49 reduced by 10 and owed at 29 keeps the 10 and asks for 19; owed at nothing, the
reduction falls to nothing. A reduction credited on an invoice of its own stands on no line the
cancellation corrects: the account's next run takes back what of it the period, as it is owed now,
no longer covers. Where something is still owed, a replacement invoice follows under a new number
and names the invoice it replaces: every charge still owed in any part, a counter-entry that lowers
it after its line, each line naming the line it replaces and each counter-entry's line the line on
the replacement whose charge it corrects (`SC-AUD-013`); a charge owed no more, and its
counter-entries, stand on no invoice that stands. Where nothing is owed any more there is no
replacement, and a replacement that would ask for less than nothing is refused. The replacement
names the parties of the invoice it replaces, the legal entity it named as the issuer and the
subscriber, rather than whichever entity `config/saas.yaml` or whatever the subscriber's record
names by then: the charges are owed between the parties of their contract, and the subscriber's
record may have kept only what its documents need (`SC-PRIV-032`). It is a business letter of its
own issue date, though: while `config/saas.yaml` names that same entity, the replacement carries the
address, the contact details and the footer lines the file names for it on that day (`SC-PRIC-092`,
`SC-PRIC-093`), so the account to pay into and the managing directors are those of the day it is
sent; the cancellation invoice keeps everything of the invoice it cancels. Where a party detail on
the cancelled invoice was wrong, such as the billing address, the name or a tax identifier, the
operator records the corrected detail with the cancellation and its reason, and the replacement
carries it; a correction of the issuer declared in `config/saas.yaml` (`SC-PRIC-092`) or of the
subscriber's legal identity (`SC-SUB-017`) applies as well. The charges on the replacement are then
invoiced there, so what was paid settles them like the others, and the cancelled invoice no longer
counts for them (`SC-PRIC-097`). What a payment for the cancelled invoice settles moves with the
charges, whether it was paid before the cancellation or confirmed by the gateway after it: it is
applied to the replacement as a new entry rather than collected again, and where there is no
replacement, or the payment exceeds it, the rest is a credit on the subscriber's account for the
operator to refund (`SC-PRIC-083`). A collection for the cancelled invoice not yet submitted to the
gateway is not submitted, and no invoice of its chain is collected while one already submitted for
any of them is unresolved (`SC-PRIC-036`). Where several payments settled the cancelled invoice,
they settle the replacement in the order they were confirmed, the oldest first, and what remains of
the most recent ones becomes the credit; each payment's share is recorded, so a later reversal takes
back exactly that payment's part (`SC-PRIC-084`). The cancellation invoice, its replacement, its
counter-entries and the movement of what was paid onto the replacement or into a credit are written
in one transaction, so an interruption leaves all of them or none, and it takes its turn with
everything else that changes the invoice (`SC-PRIC-036`), so an invoice is cancelled once and a
payment event that commits after the cancellation settles the replacement or the credit rather than
the cancelled invoice; archiving each invoice then follows `SC-PRIC-033`.

_Source:_ #572 (decided 2026-12-15) · #276 · #334 ·
`docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-126 — An issued invoice is never edited; a cancellation corrects it, keeping a reduction

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-133`.)_ 💰 An invoice is cancelled only once its document
is archived (`SC-PRIC-033`), so a cancellation never corrects a document the subscriber could not
have received. The cancellation invoice cancels the whole invoice, names it and the reason given for
it (`SC-ADM-020`), and carries the issuer and the subscriber of that invoice rather than whatever
`config/saas.yaml` or the subscriber's record names by then, so an invoice stays correctable after
either has changed. The operator may say which lines of the cancelled invoice are not owed, or owed
at a lower amount: a line whose charge asks for something — not a discount, a credit or a correction
—, owed at least nothing and below what it stands at, its charge with every correction of it written
along the chain, so the corrections of one charge never take it below nothing. Each such line moves
to what is owed of it by a counter-entry that names the charge, the cancelled invoice and the reason
(`SC-PRIC-020`), and each discount that reduced it follows — a held add-on price, and a feature
withdrawal's reduction of a booking, with that booking's charges of its period, every other discount
with the plan's —, so no discount stays standing on what is no longer asked. A discount moves in the
share its charges fell, to the cent, the remainder its own. A feature withdrawal's reduction is an
amount named for the days without the feature (`SC-PRIC-073`), not a share of the price: it keeps
that amount and falls only as far as its charges, after the other discounts on them, no longer cover
it. A month at 49 reduced by 10 and owed at 29 keeps the 10 and asks for 19; owed at nothing, the
reduction falls to nothing. A reduction credited on an invoice of its own stands on no line the
cancellation corrects: the cancellation takes back, in its own transaction, what of it the period,
as it is owed now, no longer covers, by what the account's next run would take back, and the next
invoice run issues it (`SC-PRIC-119`). Where something is still owed, a replacement invoice follows
under a new number and names the invoice it replaces: every charge still owed in any part, a
counter-entry that lowers it after its line, each line naming the line it replaces and each
counter-entry's line the line on the replacement whose charge it corrects (`SC-AUD-013`); a charge
owed no more, and its counter-entries, stand on no invoice that stands. Where nothing is owed any
more there is no replacement, and a replacement that would ask for less than nothing is refused. The
replacement names the parties of the invoice it replaces, the legal entity it named as the issuer
and the subscriber, rather than whichever entity `config/saas.yaml` or whatever the subscriber's
record names by then: the charges are owed between the parties of their contract, and the
subscriber's record may have kept only what its documents need (`SC-PRIV-032`). It is a business
letter of its own issue date, though: while `config/saas.yaml` names that same entity, the
replacement carries the address, the contact details and the footer lines the file names for it on
that day (`SC-PRIC-092`, `SC-PRIC-093`), so the account to pay into and the managing directors are
those of the day it is sent; the cancellation invoice keeps everything of the invoice it cancels.
Where a party detail on the cancelled invoice was wrong, such as the billing address, the name or a
tax identifier, the operator records the corrected detail with the cancellation and its reason, and
the replacement carries it; a correction of the issuer declared in `config/saas.yaml`
(`SC-PRIC-092`) or of the subscriber's legal identity (`SC-SUB-017`) applies as well. The charges on
the replacement are then invoiced there, so what was paid settles them like the others, and the
cancelled invoice no longer counts for them (`SC-PRIC-097`). What a payment for the cancelled
invoice settles moves with the charges, whether it was paid before the cancellation or confirmed by
the gateway after it: it is applied to the replacement as a new entry rather than collected again,
and where there is no replacement, or the payment exceeds it, the rest is a credit on the
subscriber's account for the operator to refund (`SC-PRIC-083`). A collection for the cancelled
invoice not yet submitted to the gateway is not submitted, and no invoice of its chain is collected
while one already submitted for any of them is unresolved (`SC-PRIC-036`). Where several payments
settled the cancelled invoice, they settle the replacement in the order they were confirmed, the
oldest first, and what remains of the most recent ones becomes the credit; each payment's share is
recorded, so a later reversal takes back exactly that payment's part (`SC-PRIC-084`). The
cancellation invoice, its replacement, its counter-entries and the movement of what was paid onto
the replacement or into a credit are written in one transaction, so an interruption leaves all of
them or none, and it takes its turn with everything else that changes the invoice (`SC-PRIC-036`),
so an invoice is cancelled once and a payment event that commits after the cancellation settles the
replacement or the credit rather than the cancelled invoice; archiving each invoice then follows
`SC-PRIC-033`.

_Source:_ #572 (decided 2026-12-15) · #575 · #276 · #334 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-133 — An issued invoice is never edited; a cancellation corrects it and its discounts

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-143`.)_ 💰 An invoice is cancelled only once its document
is archived (`SC-PRIC-033`), so a cancellation never corrects a document the subscriber could not
have received. The cancellation invoice cancels the whole invoice, names it and the reason given
for it (`SC-ADM-020`), and carries the issuer and the subscriber of that invoice rather than
whatever `config/saas.yaml` or the subscriber's record names by then, so an invoice stays
correctable after either has changed. The operator may say which lines of the cancelled invoice
are not owed, or owed at a lower amount: a line whose charge asks for something — not a discount,
a credit or a correction —, owed at least nothing and below what it stands at, its charge with
every correction of it written along the chain, so the corrections of one charge never take it
below nothing. Each such line moves to what is owed of it by a counter-entry that names the
charge, the cancelled invoice and the reason (`SC-PRIC-020`), and each discount that reduced it
follows — a held add-on price, a promotion on an add-on and a feature withdrawal's reduction of a
booking with that booking's charges of its period, every other discount with the plan's —, so no
discount stays standing on what is no longer asked. A discount moves in the share its charges
fell, to the cent, the remainder its own. That holds for a discount that stands on another invoice
as well, under the contract it was agreed in, once a later contract prices the period: the
cancellation takes it back in the same share, in its own transaction, by an entry that names it
and that the next invoice run issues, whether or not the tenant still exists. The difference an
upgrade added inside a period carries no discount (`SC-PRIC-132`), so where that alone is not owed
no discount moves. A feature withdrawal's reduction is an amount named for the days without the
feature (`SC-PRIC-142`), not a share of the price: it keeps that amount and falls only as far as
its charges, after the other discounts on them, no longer cover it. A month at 49 reduced by 10
and owed at 29 keeps the 10 and asks for 19; owed at nothing, the reduction falls to nothing. A
reduction credited on an invoice of its own stands on no line the cancellation corrects: the
cancellation takes back, in its own transaction, what of it the period, as it is owed now, no
longer covers, by what the account's next run would take back, and the next invoice run issues it
(`SC-PRIC-136`). Where something is still owed, a replacement invoice follows under a new number
and names the invoice it replaces: every charge still owed in any part, a counter-entry that
lowers it after its line, each line naming the line it replaces and each counter-entry's line the
line on the replacement whose charge it corrects (`SC-AUD-013`); a charge owed no more, and its
counter-entries, stand on no invoice that stands. Where nothing is owed any more there is no
replacement, and a replacement that would ask for less than nothing is refused. The replacement
names the parties of the invoice it replaces, the legal entity it named as the issuer and the
subscriber, rather than whichever entity `config/saas.yaml` or whatever the subscriber's record
names by then: the charges are owed between the parties of their contract, and the subscriber's
record may have kept only what its documents need (`SC-PRIV-032`). It is a business letter of its
own issue date, though: while `config/saas.yaml` names that same entity, the replacement carries
the address, the contact details and the footer lines the file names for it on that day
(`SC-PRIC-092`, `SC-PRIC-093`), so the account to pay into and the managing directors are those of
the day it is sent; the cancellation invoice keeps everything of the invoice it cancels. Where a
party detail on the cancelled invoice was wrong, such as the billing address, the name or a tax
identifier, the operator records the corrected detail with the cancellation and its reason, and
the replacement carries it; a correction of the issuer declared in `config/saas.yaml`
(`SC-PRIC-092`) or of the subscriber's legal identity (`SC-SUB-017`) applies as well. The charges
on the replacement are then invoiced there, so what was paid settles them like the others, and the
cancelled invoice no longer counts for them (`SC-PRIC-097`). What a payment for the cancelled
invoice settles moves with the charges, whether it was paid before the cancellation or confirmed
by the gateway after it: it is applied to the replacement as a new entry rather than collected
again, and where there is no replacement, or the payment exceeds it, the rest is a credit on the
subscriber's account for the operator to refund (`SC-PRIC-083`). A collection for the cancelled
invoice not yet submitted to the gateway is not submitted, and no invoice of its chain is
collected while one already submitted for any of them is unresolved (`SC-PRIC-036`). Where several
payments settled the cancelled invoice, they settle the replacement in the order they were
confirmed, the oldest first, and what remains of the most recent ones becomes the credit; each
payment's share is recorded, so a later reversal takes back exactly that payment's part
(`SC-PRIC-084`). The cancellation invoice, its replacement, its counter-entries and the movement
of what was paid onto the replacement or into a credit are written in one transaction, so an
interruption leaves all of them or none, and it takes its turn with everything else that changes
the invoice (`SC-PRIC-036`), so an invoice is cancelled once and a payment event that commits
after the cancellation settles the replacement or the credit rather than the cancelled invoice;
archiving each invoice then follows `SC-PRIC-033`.

_Source:_ #339 (decided 2026-12-23) · #572 (decided 2026-12-15) · #575 · #276 · #334 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost

🟢 💰 An invoice is cancelled only once its document is archived (`SC-PRIC-033`), so a cancellation
never corrects a document the subscriber could not have received. The cancellation invoice cancels
the whole invoice, names it and the reason given for it (`SC-ADM-020`), and carries the issuer and
the subscriber of that invoice rather than whatever `config/saas.yaml` or the subscriber's record
names by then, so an invoice stays correctable after either has changed. The operator may say which
lines of the cancelled invoice are not owed, or owed at a lower amount: a line whose charge asks for
something — not a discount, a credit or a correction —, owed at least nothing and below what it
stands at, its charge with every correction of it written along the chain, so the corrections of one
charge never take it below nothing. Each such line moves to what is owed of it by a counter-entry
that names the charge, the cancelled invoice and the reason (`SC-PRIC-020`), and each discount that
reduced it follows — a held add-on price, a promotion on an add-on and a feature withdrawal's
reduction of a booking with that booking's charges of its period, every other discount with the
plan's —, so no discount stays standing on what is no longer asked. A discount moves in the share
its charges fell, to the cent, the remainder its own. That holds for a discount that stands on
another invoice as well, under the contract it was agreed in, once a later contract prices the
period: the cancellation takes it back in the same share, in its own transaction, by an entry that
names it and that the next invoice run issues, whether or not the tenant still exists. The
difference an upgrade added inside a period carries no discount (`SC-PRIC-132`), so where that alone
is not owed no discount moves. A feature withdrawal's reduction is an amount named for the days
without the feature (`SC-PRIC-142`), not a share of the price: it keeps that amount and falls only
as far as what those days still cost, each by itself and after the other discounts, no longer covers
it. A month at 49 reduced by 10 and owed at 29 keeps the 10 and asks for 19; owed at nothing, the
reduction falls to nothing. A month reduced by 30, whose plan costs 25 more from its middle on, and
owed at 20 before that, keeps 25 of the 30: the first half costs 10 and bears no more than them. A
reduction credited on an invoice of its own stands on no line the cancellation corrects: the
cancellation takes back, in its own transaction, what of it the period, as it is owed now, no longer
covers, by what the account's next run would take back, and the next invoice run issues it
(`SC-PRIC-136`). Where something is still owed, a replacement invoice follows under a new number and
names the invoice it replaces: every charge still owed in any part, a counter-entry that lowers it
after its line, each line naming the line it replaces and each counter-entry's line the line on the
replacement whose charge it corrects (`SC-AUD-013`); a charge owed no more, and its counter-entries,
stand on no invoice that stands. Where nothing is owed any more there is no replacement, and a
replacement that would ask for less than nothing is refused. The replacement names the parties of
the invoice it replaces, the legal entity it named as the issuer and the subscriber, rather than
whichever entity `config/saas.yaml` or whatever the subscriber's record names by then: the charges
are owed between the parties of their contract, and the subscriber's record may have kept only what
its documents need (`SC-PRIV-032`). It is a business letter of its own issue date, though: while
`config/saas.yaml` names that same entity, the replacement carries the address, the contact details
and the footer lines the file names for it on that day (`SC-PRIC-092`, `SC-PRIC-093`), so the
account to pay into and the managing directors are those of the day it is sent; the cancellation
invoice keeps everything of the invoice it cancels. Where a party detail on the cancelled invoice
was wrong, such as the billing address, the name or a tax identifier, the operator records the
corrected detail with the cancellation and its reason, and the replacement carries it; a correction
of the issuer declared in `config/saas.yaml` (`SC-PRIC-092`) or of the subscriber's legal identity
(`SC-SUB-017`) applies as well. The charges on the replacement are then invoiced there, so what was
paid settles them like the others, and the cancelled invoice no longer counts for them
(`SC-PRIC-097`). What a payment for the cancelled invoice settles moves with the charges, whether it
was paid before the cancellation or confirmed by the gateway after it: it is applied to the
replacement as a new entry rather than collected again, and where there is no replacement, or the
payment exceeds it, the rest is a credit on the subscriber's account for the operator to refund
(`SC-PRIC-083`). A collection for the cancelled invoice not yet submitted to the gateway is not
submitted, and no invoice of its chain is collected while one already submitted for any of them is
unresolved (`SC-PRIC-036`). Where several payments settled the cancelled invoice, they settle the
replacement in the order they were confirmed, the oldest first, and what remains of the most recent
ones becomes the credit; each payment's share is recorded, so a later reversal takes back exactly
that payment's part (`SC-PRIC-084`). The cancellation invoice, its replacement, its counter-entries
and the movement of what was paid onto the replacement or into a credit are written in one
transaction, so an interruption leaves all of them or none, and it takes its turn with everything
else that changes the invoice (`SC-PRIC-036`), so an invoice is cancelled once and a payment event
that commits after the cancellation settles the replacement or the credit rather than the cancelled
invoice; archiving each invoice then follows `SC-PRIC-033`.

_Source:_ #339 (decided 2026-12-24) · #572 (decided 2026-12-15) · #575 · #276 · #334 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/invoice-cancel-cli-flow.test.js`
    - the preview is the command, and the cancellation the second one
        - without --apply it previews the invoice so numbered, and asks for neither factor nor
          confirmation
        - with --apply it asks for the second factor and the confirmation, cancels as the operator
          and records it
        - passes the corrections and the address on as typed, a correction left empty clearing its
          detail
        - passes each line on by its position, not owed as nothing and an amount as typed
- `packages/core/tests/a-cancellation-corrects-what-was-not-owed.test.js`
    - a line named as not owed, or owed in part
        - becomes what is owed of it, by a counter-entry that names it, the invoice and the reason
        - ${what}, moves by what is not owed
        - left out, stands as it stood, and no counter-entry is written
    - a discount, when what it reduced falls
        - falls in the same share, a counter-entry giving back what it no longer takes off
        - falls entirely with a plan owed no more
        - is rounded to the cent, the remainder its own
        - on half a cent, keeps the cent: away from nothing
        - held on a booking, follows the booking and leaves the plan’s discount alone
        - of the plan, follows the plan and leaves a booking’s held price alone
        - of another period, stays what it stands at
    - a feature withdrawal’s reduction, when what it reduced falls
        - keeps its amount where what is left of the month still covers it: 29 − 10
        - falls to what is left of the month where it took more: 49 off a month owed at 29
        - falls a cent short of the month where that is what is left: owed at 9.99
        - falls entirely with a month owed no more
        - is held to what the code leaves once the code has fallen in its share
        - of two, the first on the invoice keeps its amount and the second what is left
        - of a booking, follows the booking and leaves the plan alone
    - a line corrected before, along the chain
        - stands at its charge and every correction of it
        - moves from where it stands, so the corrections of a charge never take it below nothing
    - the replacement’s lines
        - carry a line owed in part with its counter-entry after it, naming it
        - leave out a line owed no more and what follows it, and keep a line that was nothing
        - are none where nothing is owed any more, a line of nothing aside
        - renumber a correction line carried over, still naming its charge’s line
- `packages/core/tests/a-reversal-takes-a-payment-back.test.js`
    - what a reversal opened, gathered on the invoice that stands in its chain
        - a give-back settles the replacement of a cancelled invoice the reversal opened
        - keeps the invoice where a cancellation left no replacement, and counts in cents
- `packages/core/tests/an-invoice-is-corrected-by-a-cancellation.test.js`
    - the cancellation invoice
        - states the cancelled invoice reversed, each line naming the line it cancels
        - carries the cancelled invoice’s parties, footer, treatment and period, not what holds
          today
        - asks for nothing: no payment, due on the day it is issued, nothing paid on issue
        - is numbered in the year of its issue date in the installation’s zone: ${why}
    - the replacement
        - invoices the same charges, each line naming the line it replaces, under the treatment
          decided now
        - names the parties and the footer it is given, and keeps the cancelled invoice’s period
        - runs its payment term from its own issue date
        - collected by direct debit, falls due on the day it is announced to be collected
        - takes over what was paid, as far as it owes it: ${why}
        - without a payment method in use, is collected by nothing
    - the subscriber a replacement names before the operator corrects it
        - takes each correction of its legal identity recorded after the invoice, the oldest first
        - leaves one recorded before the invoice, or at the same moment, to the invoice
    - the operator’s corrections of the subscriber
        - are applied, and recorded each with the value it replaced
        - a detail given as it stands, or none given, corrects nothing
        - a detail may be cleared, but a party is never named by nothing
    - each payment’s share of a cancelled invoice
        - is what its settlements there still come to, as each is signed
        - counts in cents, not in binary fractions
        - of a payment that was not read stops the cancellation
        - moves onto the replacement the oldest first, and what it does not take is credited
        - moves by what the replacement owes: ${why}
        - confirmed at the same moment, move in the order of their ids
        - state as paid on the replacement what moves onto it, a share below nothing counting for
          nothing
        - of nothing, or taken back in full, move nothing
    - what a corrected invoice owes
        - a cancelled invoice and its cancellation invoice owe nothing, whatever they state
        - any other owes its total less what is settled
- `packages/core/tests/an-invoice-row-becomes-a-record.test.js`
    - an invoice row becomes a record
        - that says what it corrects, as a cancellation invoice or a replacement, from either
          adapter’s row
- `packages/invoice-zugferd/tests/renders-an-invoice-the-german-adapter-accepts.test.js`
    - a replacement
        - paid already, states what was paid and that nothing is due, and names no way of paying
        - paid in part, announces the debit of what is left alone
    - a replacement that lowers a line
        - names, beside the counter-entry, the line it corrects, in the file and on the page
- `packages/nest/tests/a-cancellation-reads-on-its-own-transaction.test.js`
    - an invoice cancelled where a query beside its transaction is refused
        - is previewed with every read on the preview's transaction
        - is cancelled with every read and write on its transaction
- `packages/nest/tests/a-cancellation-takes-back-the-rest.test.js`
    - the reductions of the month move with the cancellation, and need no later run
        - a reduction ${name}
        - a month still running: what its reduction no longer covers goes back at once
        - a reduction from a day still to come is left to the run of that day
- `packages/nest/tests/a-corrected-vat-id-is-checked-and-recorded.test.js`
    - the tax origin of a party an invoice names
        - counts its number as validated where the record holds that same number with a valid check
        - counts a number the record does not hold as not validated, and takes the party’s country
        - counts a number the record held and no longer holds as not validated, however its check
          went
        - counts the record’s own number as not validated where its check found it invalid
- `packages/nest/tests/a-discount-goes-with-what-it-is-on.test.js`
    - an invoice cancelled over an add-on given for free
        - owed at ${JSON.stringify(owed)}: ${left}, the promotion following the add-on alone
- `packages/nest/tests/a-discount-line-names-what-it-takes-off.test.js`
    - an invoice
        - is corrected under the title it was issued with
        - a cancellation says what else moves by the title it was invoiced under
- `packages/nest/tests/a-discount-on-another-invoice-follows-its-charge.test.js`
    - a discount on another invoice than the charge it is on
        - ${what}: the month asks ${asks}
        - cancelled twice: each cancellation moves the discount from where it stands
        - a price held: the rest is what is left of it, and is taken back with it
        - is taken back under the contract it stands on, and the operator is shown it before
        - what was left of it as the plan turned yearly follows the year
        - stays where only the difference of an upgrade is not owed: it was on the old price
        - follows with the tenant deleted: the journal and the contracts say it
        - whatever is discounted, cancelled and ended: the month asks what is owed of each item
- `packages/nest/tests/a-new-discount-beside-a-running-code-comes-off.test.js`
    - what follows from the month it comes off in
        - a price held for the add-on on the line of the code › the invoice cancelled, ${what}
        - a price held for the add-on on the line of the code › an end at once credits each item its
          own rest
- `packages/nest/tests/a-replacement-names-the-issuer-of-its-own-day.test.js`
    - a replacement names the issuer as the file names it on the day it is issued
        - the same entity moved: the new address and footer on the replacement, the old ones on the
          cancellation invoice
        - a correction of the entity declared since: the corrected name on the replacement, the old
          one on the cancellation invoice
        - another entity, connected by nothing recorded: the replacement keeps the cancelled
          invoice’s issuer, and no footer lines
- `packages/nest/tests/a-withdrawn-feature-is-charged-less.test.js`
    - a reduction on an invoice cancelled in part keeps the amount named for its days
        - reduced by 10 and owed at 29: the 10 stays, April asks 19, and no run moves it
        - reduced by 10 and owed at nothing: the reduction falls to nothing with it
        - reduced by 49 and owed at 29: the reduction falls to the 29 left, never below nothing
    - a reduction credited on an invoice of its own, after the period’s invoice is cancelled
        - owed at nothing: the next run takes the 5 back, and April asks nothing
        - owed at 29: the 5 stays, 24 in all
        - owed at 8: the days cost 4 of it, and the next run takes back 1
        - ended at once on the 20th, then owed at nothing: what is left of the reduction goes back
          too
    - a reduction credited on an invoice of its own, the period’s invoice cancelled more than once
        - owed at 8, then its replacement owed at nothing: 1 goes back, then the 4 left, each an
          entry of its own
        - owed at 29, at 8, at 3 and at nothing in turn: each run takes back what the cancellation
          before it left uncovered
        - two runs at once after the second cancellation write its move once
    - a reduction whose feature returns on 25 April, April’s invoice cancelled before that day
        - credited knowing the return, owed at nothing: the 24.50 go back at once, and nothing on
          the 25th
        - credited knowing the return, owed at 29: the 10 its 15 days no longer cost go back at once
        - charged with April knowing the return on the 21st, owed at 29: what its 20 days no longer
          cost goes back at once
        - credited before the return was recorded, owed at 29: what even its 21 days no longer cost
          goes back at once, the rest on the 25th
        - credited before the return was recorded, owed at nothing: all of it goes back at once
        - credited before the return was recorded, owed at 29, and brought up to date only after the
          return: both in one run
        - cancelled only after the return, to 29 and then to nothing: the days went back on the
          25th, each cancellation takes back what it leaves uncovered
        - credited ${when}, owed at 29: what goes back at once is ${atOnce}, and the 25th takes back
          what only a credit made before that record held
- `packages/nest/tests/an-invoice-is-cancelled.test.js`
    - an invoice cancelled by the operator
        - is written as its preview showed it, and the preview writes nothing
        - is reversed by its cancellation invoice, which asks for nothing, and replaced under a term
          of its own
        - collected by direct debit, the replacement announces its own day
        - names the subscriber as the operator corrected it, and as its legal identity was corrected
          since, not its contact details
        - decides the replacement’s tax for the parties it names: a case the adapter does not treat
          is refused, and nothing is written
        - paid already, moves what was paid onto the replacement, which is then collected no further
        - paid in part, the replacement is collected for the rest alone
        - states as paid on the replacement what moves onto it, and no share below nothing
        - withdraws a collection of it planned and not yet made
    - a cancellation refused
        - for an invoice that does not exist
        - for an invoice cancelled already, and for a cancellation invoice, drawing no number
        - while the invoice’s document is not archived
        - where the subscriber can be reached at no address, until one is given
        - for an invoice that states a credit
        - where the direct debit in use names no mandate the replacement could announce
        - at every start without the transaction it is written on
    - a cancellation that says what was not owed
        - lowers a line owed in part, its discount in the same share, by counter-entries the
          replacement carries
        - owed no more, leaves no replacement, its charges and their counter-entries on no invoice
          that stands
        - owed no more and paid, credits everything that was paid
        - owed in part and paid, credits what the replacement no longer asks for
        - is written as its preview showed it, held to the digest of that preview
        - is refused where it ${what}, and nothing is written
        - names the line where it ${what}
        - names what a line stands at and what was said of it as amounts of the invoice’s currency
        - names what was said as it was said where it is no amount
        - lowers a held add-on price with its booking, read off its contract line, and leaves the
          plan’s discount
        - keeps a feature withdrawal’s reduction at its amount, read off its contract line, while
          the code shrinks
        - owed for a cent less than all of it, is written
        - is refused where what is left asks for less than nothing, and nothing is written
        - names what the replacement would ask for as an amount of the invoice’s currency
- `packages/nest/tests/each-discount-line-names-what-it-is-on.test.js`
    - the lines on what the customer gets
        - cancelling half of the add-on takes half of its discount back, and none of the plan’s
- `packages/tax-de/tests/an-invoice-document-is-the-file-german-law-asks-for.test.js`
    - a replacement
        - that took over what was paid for the invoice it replaces › stating it as paid, and the
          amount due less it, passes
        - that took over what was paid for the invoice it replaces › stating ${what} is refused

<!-- END proof -->

### SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns

🟢 💰 A cancellation says an invoice was wrong (`SC-PRIC-143`); an invoice its subscriber will not
pay is right and cannot be collected. Once the subscriber has no live tenant, the operator writes
off what such an invoice still owes, as an entry of its own — the day in the installation's zone,
the amount and the reason (`SC-ADM-064`) — and the invoice stays as it was issued: the claim stands
in law, and the operator only stops pursuing it. What is written off is no longer collected or
offered for payment, counted among the open items (`SC-ADM-066`) or held against a tenant as unpaid
(`SC-PRIC-104`), and keeps no claim on the subscriber's data (`SC-PRIV-032`); while any of it stands
written off, the invoice is not cancelled. An entry is never changed or removed; what changes a
write-off is another entry, and each is written in the invoice's turn (`SC-PRIC-036`). A reversal
that opens the invoice again (`SC-PRIC-084`) leaves the write-off as it stands: what it opened is
owed, collected and, where it is not paid either, written off by an entry of its own. A write-off is
taken back by an entry with the day, the amount and why: in full once the subscriber has a live
tenant again by a join (`SC-ADM-027`), whose preview names each such invoice, unless the operator
keeps one written off there with a written reason (`SC-ADM-065`), such as a discharge the debtor was
granted; the invoice is then collected with the payment method in use (`SC-PRIC-127`) and holds the
tenant back as any unpaid invoice does (`SC-PRIC-104`). And as far as money the gateway brings for
the invoice afterwards — a dispute won (`SC-PRIC-086`), a payment reported late — goes beyond what
the invoice still owed, that money settles what was written off rather than becoming a credit. The
export for the tax advisor carries every entry beside the invoice's settlements (`SC-ADM-043`);
whether and when the tax is corrected is the bookkeeping's to decide.

_Source:_ #339 (decided 2026-12-15) · #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-join-beside-another.integration.test.js`
    - a join takes turns with what else writes what stands written off, against PostgreSQL
        - a late payment of what stands written off first: the join waits for the chain, and takes
          nothing back
        - the join first: the late payment waits, and settles what the join took back
        - a second write-off between its turns: the join waits at the account, and takes both
          entries back
        - a late payment after a join that kept the invoice written off settles it, taken back by
          the payment
- `packages/adapter-drizzle/tests/integration/a-page-payment-beside-another.integration.test.js`
    - a payment made on a page takes turns with what else writes the chain, against PostgreSQL
        - the payment first: a write-off waits, and is refused for what the payment settled
        - a write-off once the page ended: a payment there waits, and takes the entry back
- `packages/adapter-drizzle/tests/integration/a-write-off-beside-another.integration.test.js`
    - a write-off takes turns with what else writes the account or the chain, against PostgreSQL
        - a second write-off waits, and is refused for an invoice that owes nothing
        - a payment first: the write-off waits, and is refused for what the payment settled
        - the write-off first: the payment waits, and its money counts once
        - a join first: the write-off waits, and is refused for the tenant the join gave
        - the write-off first: the join waits, and takes the entry back
        - a join moving the invoice: the write-off takes the turn of the account it moved to
        - a cancellation first: the write-off waits, and is refused for an invoice cancelled
        - the write-off between its turns: a cancellation waits, and neither is aborted
        - the write-off first: a reduction waits to begin, and begins after it
        - a deletion begun after the deletions were read lets no write-off through
- `packages/adapter-prisma/tests/integration/a-join-beside-another.integration.test.js`
    - a join takes turns with what else writes what stands written off, against PostgreSQL
        - a late payment of what stands written off first: the join waits for the chain, and takes
          nothing back
        - the join first: the late payment waits, and settles what the join took back
        - a second write-off between its turns: the join waits at the account, and takes both
          entries back
        - a late payment after a join that kept the invoice written off settles it, taken back by
          the payment
- `packages/adapter-prisma/tests/integration/a-page-payment-beside-another.integration.test.js`
    - a payment made on a page takes turns with what else writes the chain, against PostgreSQL
        - the payment first: a write-off waits, and is refused for what the payment settled
        - a write-off once the page ended: a payment there waits, and takes the entry back
- `packages/adapter-prisma/tests/integration/a-write-off-beside-another.integration.test.js`
    - a write-off takes turns with what else writes the account or the chain, against PostgreSQL
        - a second write-off waits, and is refused for an invoice that owes nothing
        - a payment first: the write-off waits, and is refused for what the payment settled
        - the write-off first: the payment waits, and its money counts once
        - a join first: the write-off waits, and is refused for the tenant the join gave
        - the write-off first: the join waits, and takes the entry back
        - a join moving the invoice: the write-off takes the turn of the account it moved to
        - a cancellation first: the write-off waits, and is refused for an invoice cancelled
        - the write-off between its turns: a cancellation waits, and neither is aborted
        - the write-off first: a reduction waits to begin, and begins after it
        - a deletion begun after the deletions were read lets no write-off through
- `packages/core/tests/a-join-reads-what-stands-written-off.test.js`
    - what a join reads as written off of a subscriber’s invoices
        - nothing where no invoice of it holds an entry
        - each invoice by its number, what stands and what is pursued beside it
        - one invoice alone, where only it holds an entry
        - only the invoices of the subscriber asked for
        - what stands after a taking back in part, and none of an invoice taken back in full
        - the day of the latest write-off where it was written off twice
        - in the order of their numbers whatever a store reads, by code points
        - refuses to name one whose debt it did not read
    - whether a join reads what stands written off
        - where the schema keeps the invoices, what settles and corrects them, and the entries
        - not where it leaves out ${model}
- `packages/core/tests/a-join-takes-back-what-was-written-off.test.js`
    - a join takes back what stands written off of the earlier subscriber
        - all of an invoice written off in full
        - what was written off of an invoice paid in part, and no more
        - what was written off of an invoice a reversal opened again, the reopened part left owed
        - each such invoice, in the order the join read them
        - nothing where nothing stands written off
    - what the subscriber joined brings written off
        - moves with it and stays written off: the join takes nothing of it back
        - is not the operator’s to keep: naming it refuses the join
- `packages/core/tests/an-export-is-what-was-recorded-by-its-moment.test.js`
    - the schema an export is published under
        - names the kinds and occasions of the entries core writes, no more, and never who wrote one
    - what an export holds of what was written off
        - as of a moment before an entry is what an export taken then held, row for row and byte for
          byte
        - holds an entry recorded ${when}: ${held ? 'yes' : 'no'}
        - writes each kind and occasion with what it names, and never who wrote it
        - names the day an entry was written on, as it was recorded, not the day its moment falls on
          now
        - holds the entries of the invoices of the months, written after the months ended too, and
          none of an invoice outside them
        - holds no entry of an invoice of the months issued after the moment
        - lists the entries by invoice, then by when each was recorded, then by id, however the
          store handed them
        - in ${locale}, with nothing written off, is a table of its header alone
        - write a reason as every text cell: a formula defused, a separator and a quote quoted
        - are counted in the manifest
- `packages/core/tests/an-invoice-nobody-will-pay-is-written-off.test.js`
    - an invoice written off
        - for all it owes stands written off on the day, for its total
        - after a payment in part stands written off for the rest
        - is open again by what a reversal opened, and only that is owed
        - a second time for what a reversal opened stands written off in full, on the day of the
          later write-off
        - whose reversal the gateway gave back owes nothing again, and the write-off stands
        - in full after a reversal, then given back, stands written off for what money did not
          settle
        - and paid in part late stands written off for what the payment did not settle
        - and paid late in full is paid on the day the money arrived
        - after a reversal, and paid late beyond what was open, stands written off for what is left
        - paid late in full and reversed then is owed in full again
        - does not move another invoice of the subscriber
    - what of an invoice is pursued, at the cent
        - of ${owed} with ${writeOff} written off
        - adds in cents what binary fractions would not
        - counts a taking back against what stands written off
    - an invoice written off keeps nothing of its subscriber
        - and its account owes only what a reversal opened
    - an entry read back
        - of a write-off, as Drizzle reads it
        - of a write-off, as Prisma reads it: a Decimal and a day at midnight UTC
        - of a taking back by a join, naming the join
        - of a taking back by money, naming the settlement
        - stops the read, naming its row, ${what}
    - an entry as a store writes it
        - reads back as the entry it was, ${what}
- `packages/core/tests/money-after-a-write-off-takes-it-back.test.js`
    - money after a write-off takes the write-off back
        - what › takes back ${takesBack}, what the money brought beyond what was pursued
        - what › is pursued for nothing once taken back, and takes nothing back again
        - what › stands as what is left written off, or paid where nothing is
        - what › counts in the account as neither owed nor a credit
        - what › keeps no claim on the subscriber
        - what › is written off no further, as an invoice that owes nothing
    - what a payment takes back of a write-off, at the cent
        - of ${gross} with ${written} written off, a payment of ${money} takes back ${expected}
        - takes back no more than stands written off, where the invoice owes less than nothing
        - takes back only what still stands written off after an earlier taking back
        - adds in cents what binary fractions would not
        - takes nothing back of an invoice whose total is negative and that nothing is written off
          of
- `packages/nest/tests/a-reversal-after-the-reduction-opens-what-was-paid.test.js`
    - a payment taken back after its subscriber was reduced
        - opens what it settled alone, writes to nobody and collects nothing
        - is written off by the operator as an entry of its own beside the earlier one
- `packages/nest/tests/an-invoice-written-off-is-not-cancelled.test.js`
    - an invoice of which something stands written off
        - is not cancelled, nor previewed, naming the amount and the day; nothing is written
        - names the amount written off to the cent, with its currency, in the server’s sentence
        - is not cancelled while what a reversal opened again is owed beside it
- `packages/nest/tests/an-operator-exports-the-invoice-register.test.js`
    - what an export holds of what was written off
        - holds each entry recorded by the moment, by its invoice and when it was recorded, and
          never who wrote it
        - is the same archive, byte for byte, asked for as of a moment before an entry recorded
          since
        - holds an entry recorded ${when} five minutes before the request, where no moment is asked
          for: ${held ? 'yes' : 'no'}
- `packages/nest/tests/an-operator-joins-a-returning-customer.test.js`
    - a join takes a write-off back on a day
        - the installation’s, whatever the server’s, at the moment it is made
- `packages/nest/tests/an-operator-reads-the-invoice-register.test.js`
    - a page of the register
        - names what was written off of each invoice, read outside the tenants’ row-level policy
- `packages/nest/tests/an-operator-writes-off-what-an-invoice-owes.test.js`
    - the operator writes off what an invoice still owes
        - as an entry of its own with the day, the amount and the reason, the invoice as it was
          issued
        - on the day the installation’s zone has begun, not the day of UTC
        - partly paid, exactly what is still owed, the payment left standing
        - withdraws a collection of it only planned
        - of one subscriber leaves another subscriber’s invoice, live tenant and deletion alone
        - takes the turn of the subscriber’s account before the turn of the invoice’s chain, on one
          transaction
- `packages/nest/tests/money-after-a-write-off-takes-it-back.test.js`
    - a payment reported after a write-off
        - of part of it takes back as much, naming its settlement, on the day it arrived
        - of all of it takes back all of it, and the invoice is paid
        - beyond all of it takes back all of it, and only the rest is a credit
        - is audited once its transaction committed, with the invoice, the amount and the settlement
        - whose transaction fails after the taking back is not audited
        - reported twice takes back once, and is audited once
        - takes back nothing of an invoice nothing is written off of
        - for an invoice cancelled since takes back of the replacement it settles
        - whose taking back cannot be written leaves the payment unrecorded, so the gateway reports
          it again
    - a reversal the gateway gives back after a write-off
        - takes nothing back where what it opened is still owed
        - takes back what it brings where that was written off too, naming its settlement
        - beyond what is still pursued takes back only what goes beyond it
        - in two parts takes back each part once, each naming its own settlement
        - in a part given back after another names its own settlement, not the earlier one
        - reported twice takes back once
    - a payment that took a write-off back, reversed in turn
        - opens the invoice again for all of it, which is written off anew
    - a credit of another invoice beside a write-off
        - is paid out by the operator, and the write-off stands as it was made
        - is refunded in the gateway, more than it was, and the write-off stands as it was made
- `packages/nest/tests/the-record-reads-what-is-written-off.test.js`
    - the tenant’s list of an invoice written off
        - says nothing is to pay for it, names neither amount nor day nor the write-off, and counts
          it among nothing owed
    - money given back after a write-off, beyond what is still pursued
        - is read by the record as written off for what it did not bring, owing nothing, and offers
          nothing to write off
        - holds no claim on the subscriber, and the tenant reads it as nothing owed
- `packages/nest/tests/what-becomes-of-a-page-is-recorded.test.js`
    - a payment made on a page
        - takes back what was written off of the invoice, as a collected one does
- `packages/nest/tests/what-follows-a-join-for-what-was-written-off.test.js`
    - an invoice a join took back
        - is collected by card in the next run with the payment method the customer brought, though
          entered before the reversal was decided
        - is announced as a direct debit and collected on the day the announcement names
        - holds the tenant back from the next run until it is paid, and lets it go once it is
        - is collected where it was issued without a payment method and the one the customer brought
          is older than the invoice
        - is not collected of its own where the reversal was decided at the moment of the join or
          after it
        - is not written off again while the tenant is live
        - is cancelled as any open invoice is
    - an invoice a join took back whose direct debit failed before it was written off
        - is announced by the next run and collected on the day the announcement names
        - is announced at once where the tenant pays now
        - waits for the failure no run followed up yet, and is announced after the subscriber heard
          of it
        - waits for the notice of the failure that is recorded and not delivered yet
    - an old invoice of the earlier subscriber, never written off
        - is not collected of its own with the payment method the customer brought, entered before
          the reversal was decided
    - an invoice a join kept written off
        - asks nothing of the tenant: no run collects it, paying now starts nothing, and nothing
          holds the tenant back
        - is not cancelled
        - reaches the tenant as one with nothing to pay, and no answer to it names the amount, the
          day or why
    - what a reversal opens beside what a join kept written off
        - is owed and holds the tenant back, is not written off while it is live, and is collected
          with a payment method entered after
- `packages/nest/tests/what-is-written-off-is-collected-no-further.test.js`
    - what stands written off of an invoice
        - is left out of what a reversal tells the subscriber is owed again
        - in full leaves a failure of its collection to nobody, and plans no other attempt
        - in full is nothing the tenant paying now waits for
        - in all but a cent leaves the cent for the tenant paying now to wait for
        - in full lifts the reason its invoice holds the tenant back for
        - in part lifts nothing: what is still pursued holds the tenant back
    - a former customer’s invoice the operator wrote off
        - is owed only for the part its payment’s reversal opened ${when} the due date, which no run
          collects with the reversed card
        - still sends the notice of a failure recorded before the write-off, once
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - what of an invoice is written off is recorded as entries
        - a database from before ends up with the schema the fragments declare, twice
        - a table ${ground} gains what it lacks, twice
        - a table without its checks that holds an entry the platform does not write is refused,
          with a sentence
        - a write-off, a second one of the same invoice and each taking back go in ${ground}
        - ${what} is refused ${ground}
        - an installation whose invoices are not collected is left without the table, and runs
          through
- `packages/ui-vue/tests/an-operator-cancels-an-invoice.test.js`
    - a cancellation beside what is written off
        - ${what}: ${offered ? 'offered' : 'not offered'}
- `packages/ui-vue/tests/an-operator-writes-off-an-invoice.test.js`
    - the payment cell of an invoice in the record
        - lists each entry, the earliest first: a write-off with its reason, a taking back with what
          caused it
        - lists none beside an invoice nothing of which was ever written off
        - says an invoice written off by its one entry once, with the reason
        - says an invoice written off by two entries as it stands, and each entry beside it
- `packages/ui-vue/tests/component/an-operator-reads-the-invoice-register.test.ts`
    - the register of invoices
        - offers no cancelling of an invoice of which something stands written off
- `packages/ui-vue/tests/component/an-operator-writes-off-an-invoice.test.ts`
    - the invoices in the record of a former customer
        - list beside each what was written off and why, and offer a write-off only where something
          is owed
        - list each entry beside an invoice written off by more than one
        - offer no cancellation of an invoice of which something stands written off
        - offer no write-off while a tenant of the subscriber lives
        - offer no write-off where the platform does not serve it
- `examples/notesapp/tests/integration/a-returning-customer-is-asked-for-what-was-written-off.integration.test.mjs`
    - a customer of the notes app comes back after its invoice was written off, on PostgreSQL
        - joined as it stands, the invoice is owed again and collected with the card it brought
        - joined with the invoice kept written off, nothing is asked of it, and it is not told why
- `examples/notesapp/tests/integration/an-invoice-nobody-will-pay-is-written-off.integration.test.mjs`
    - an invoice of a former notes app customer written off on PostgreSQL
        - keeps the subscriber while the invoice is owed
        - is written off with its reason on the installation’s day, and the invoice stays as it was
          issued
        - is refused a second time, as an invoice that owes nothing
        - lets the next run reduce the subscriber, which keeps the entry and its reason

<!-- END proof -->

### SC-PRIC-119 — A cancellation takes back what it leaves a rest credited or set off too high

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-136`.)_ 💰 The unused rest of a period may stand on
another invoice: credited when the subscription or an add-on ended at once (`SC-PRIC-075`) or when
something came to hold an add-on whole (`SC-PRIC-109`), or set off against the plan period that
replaced it (`SC-PRIC-116`). The cancellation of an invoice of that period takes back what its
corrections lower the rest by, in its own transaction, so it needs no later run: after an end, none
may come. What was credited or set off too much is asked under the line that gave it, by an entry of
its own that names the cancelled invoice and the entry it moves. A month at 49 ended on 20 April is
credited 17.97 for its eleven days: cancelled in full, 17.97 is taken back; owed at 29, 7.33, and
10.64 stays credited. Where a year at 990 replaced that month on 16 April, the year was charged
965.50: with the month cancelled in full, it asks the 24.50 as well.

What a withdrawal's reductions took off the period moves in the same step and by the amounts the
account's next run would move it by (`SC-PRIC-126`). A period that set off less costs more, so what
was credited or set off of its own rest grows with it. The operator sees all of it before confirming
(`SC-UI-017`), the audit log names it, and the invoice run issues it, everything under one contract
on one invoice.

Each cancellation moves what it changes and no more: a replacement cancelled again takes back its
own part, and what was taken back and the operator then says is not owed, by cancelling that
invoice, stays waived. No more is taken back than was credited or set off, and nothing is asked
under a period the operator has said is not owed at all. A cancellation and a run of the account
take turns, so a rest credited while the invoice is being cancelled is credited at what the period
still costs, or taken back.

Where it stops: each entry rounds to the cent by itself, so an account may differ by a cent from one
whose invoice was cancelled before the end. Once the subscription is gone — with its deleted tenant,
or replaced by the application with another — only the rest is taken back; how many days a feature
was missing is no longer known, and its reductions stay as they stand.

_Source:_ #339

### SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high

🟢 💰 The unused rest of a period may stand on another invoice: credited when the subscription or an
add-on ended at once (`SC-PRIC-075`) or when something came to hold an add-on whole
(`SC-PRIC-109`), or set off against the plan period that replaced it (`SC-PRIC-116`). The
cancellation of an invoice of that period takes back what its corrections lower the rest by, in its
own transaction, so it needs no later run: after an end, none may come. What was credited or set off
too much is asked under the line that gave it, by an entry of its own that names the cancelled
invoice and the entry it moves. A month at 49 ended on 20 April is credited 17.97 for its eleven
days: cancelled in full, 17.97 is taken back; owed at 29, 7.33, and 10.64 stays credited. Where a
year at 990 replaced that month on 16 April, the year was charged 965.50: with the month cancelled
in full, it asks the 24.50 as well.

What a withdrawal's reductions took off the period moves in the same step and by the amounts the
account's next run would move it by (`SC-PRIC-143`). A period that set off less costs more, so what
was credited or set off of its own rest grows with it. The operator sees all of it before confirming
(`SC-UI-017`), the audit log names it, and the invoice run issues it, everything under one contract
on one invoice.

Each cancellation moves what it changes and no more: a replacement cancelled again takes back its
own part, and what was taken back and the operator then says is not owed, by cancelling that
invoice, stays waived. No more is taken back than was credited or set off, and nothing is asked
under a period the operator has said is not owed at all. A cancellation and a run of the account
take turns, so a rest credited while the invoice is being cancelled is credited at what the period
still costs, or taken back.

Where it stops: each entry rounds to the cent by itself, so an account may differ by a cent from one
whose invoice was cancelled before the end. Once the subscription is gone — with its deleted tenant,
or replaced by the application with another — the rest is taken back, and so is a discount on
another invoice (`SC-PRIC-143`); how many days a feature was missing is no longer known, and its
reductions stay as they stand.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-cancellation-beside-a-run.integration.test.js`
    - a cancellation and a run of the account take turns, against PostgreSQL
        - the end’s run first: the cancellation waits, and takes back what it credited
        - the cancellation first: the end’s run waits, and credits what the month still costs
        - without the turn the two pass each other, and the credit stays
- `packages/adapter-prisma/tests/integration/a-cancellation-beside-a-run.integration.test.js`
    - a cancellation and a run of the account take turns, against PostgreSQL
        - the end’s run first: the cancellation waits, and takes back what it credited
        - the cancellation first: the end’s run waits, and credits what the month still costs
        - without the turn the two pass each other, and the credit stays
- `packages/cli/tests/invoice-cancel-cli-flow.test.js`
    - the commands
        - what else of the account moves › is printed by the preview, each with its days, its amount
          and why
        - what else of the account moves › is printed after --apply, with a replacement and without
        - what else of the account moves › is not mentioned where nothing else moves
- `packages/nest/tests/a-cancellation-and-a-run-take-turns.test.js`
    - a cancellation and a run of the account take turns
        - the end’s run first: the cancellation waits, and takes back what it credited
        - the cancellation first: the end’s run waits, and credits what the month still costs
        - without the turn the two pass each other, and the credit stays
- `packages/nest/tests/a-cancellation-takes-back-the-rest-set-off.test.js`
    - a month set off against a year and then cancelled: the year asks the difference
        - upgraded, then cancelled: ${name}
        - cancelled, then upgraded, comes to the same: ${name}
        - the entry is the year’s: its contract, its line, its period
        - owed at 29, then its replacement owed at nothing: 10, then the 14.50 left
        - a reduction on its own invoice moves first, and the rest by what April costs then
    - an add-on that ran beside the month was set off nowhere: the year asks nothing for it
        - only the add-on owed at nothing: the account falls by its 10
        - the whole of April owed at nothing: the plan’s 24.50, and nothing for the add-on
    - what the operator has said of the year stands
        - the year not owed at all: April’s cancellation asks nothing under it
        - the year owed in part: what April no longer covers is asked beside it
        - a take-back waived stays waived when April is lowered once more
        - never more than the year set off, where an application charged it itself
    - a year returned from into a month: the month asks what the year no longer covers
        - back on a month at 59: ${name}
    - a period that set off less costs more, and its own rest grows with it
        - the year ended at once too: of the 24.50 asked, its unused days go back
        - a month returned into twice › the second return is credited its share of what the first
          asks more
        - a month returned into twice › the second month owed at 5: its 5 are credited, and no more
- `packages/nest/tests/a-cancellation-takes-back-the-rest.test.js`
    - a month ended at once and then cancelled: the rest credited falls with it
        - ended, then cancelled: ${name}
        - cancelled, then ended, comes to the same: ${name}
        - every charge still owed, only the address corrected: nothing is taken back
        - a cent less owed on the last day of the month moves no rest: nothing is written
        - the entry stands under the credit’s contract line and names the invoice and the credit
    - each cancellation takes back what it moves
        - owed at 29, then its replacement owed at nothing: 7.33, then the 10.64 left
        - a take-back the operator says is not owed stays waived
        - waived beside a reduction it was offset by: that reduction is the customer’s again
        - a take-back waived, and the month lowered once more: only what that moves is taken back
        - never more than the credit holds, where an application credited less itself
    - the reductions of the month move with the cancellation, and need no later run
        - a reduction ${name}
        - a month still running: what its reduction no longer covers goes back at once
        - a reduction from a day still to come is left to the run of that day
    - an add-on’s rest falls with the add-on’s charge
        - ended with the subscription, the add-on owed at nothing: its 3.67, and the plan’s rest
          stays
        - ended by a change that holds it whole: taken back under the contract that credited it
    - an add-on at 15 ended at once on the 16th, then from the 1st by a change made late
        - April cancelled, the add-on owed at ${owed}: each credit gives back what its own days lose
        - April cancelled between the two ends, the add-on owed at ${owed}, comes to the same
        - cancelled again at less: each cancellation takes back its own part
        - a take-back the operator says is not owed stays waived for both
    - what stands beside the month is left as it is
        - a month that began after the end, credited whole: all of it is taken back, April’s rest is
          not
        - a credit of another subscription for the same days is never read
        - the tenant deleted since: the rest is taken back from the journal and the contracts, and
          invoiced
        - the tenant deleted since, a reduction on its own invoice: no more than was credited
    - a return after an end at once, beside the month cancelled
        - owed at ${owed} before the return: the return costs its whole price
        - owed at ${owed} after the return: the same is taken back, and the return is left alone
    - what the operator is shown is what is written
        - the preview names the entries, writes none, and the cancellation writes those
        - a minute later it is the same preview; ended in between, it is refused with the new one
        - a minute later the digest of a preview that moves the account holds
        - the audit log names each entry
- `packages/nest/tests/a-discount-on-another-invoice-follows-its-charge.test.js`
    - a discount on another invoice than the charge it is on
        - a price held: the rest is what is left of it, and is taken back with it
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - what else of the account an invoice cancelled from the subscriber’s record moves
        - is shown before the second factor, each with its amount, why and its days
        - is not mentioned where nothing else moves

<!-- END proof -->

### SC-PRIC-089 — A cancellation is titled as one, and a correction names the invoice it corrects

🟢 💰 The shipped renderer gives a cancellation invoice the title "Stornorechnung", never
"Gutschrift", which German VAT law reads as a statement of self-billing by the recipient, and the
EN 16931 type of a credit note. Its page states the amounts of the invoice it cancels reversed, so
that the two add up to nothing, and asks for nothing; its XML states them as a credit note does, as
they stood on that invoice. A replacement is an invoice. Each names the invoice it corrects by number
and issue date, on the page and as the document reference a program reads, together with the reason
given for the cancellation, and each of its lines names the line it cancels or replaces
(`SC-AUD-013`). The format's own validators check both in CI, as they check every invoice
(`SC-PRIC-078`), and the German adapter's check of a document refuses one whose type, figures or
reference are not what the invoice records.

_Source:_ #334 (decided 2026-10-18) · #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/invoice-zugferd/tests/renders-an-invoice-the-german-adapter-accepts.test.js`
    - a cancellation invoice
        - is titled Stornorechnung on its page and in its metadata, and no document is a Gutschrift
        - names the invoice it cancels and why, beside its facts and under its title
        - states the cancelled amounts reversed, each line naming the line it cancels, and asks for
          nothing
        - names no way of paying, whatever payment method its record still carries
        - under the reverse charge states its tax as nothing, not as minus nothing
        - carries a credit note stating the cancelled invoice’s amounts, naming it and why
    - a replacement
        - is an invoice naming the invoice it replaces and why, and each line the line it replaces
        - paid already, states what was paid and that nothing is due, and names no way of paying
        - paid in part, announces the debit of what is left alone
- `packages/tax-de/tests/an-invoice-document-is-the-file-german-law-asks-for.test.js`
    - a cancellation invoice
        - stating the cancelled figures as a credit note, naming the invoice it cancels, passes
        - ${what} is refused
    - a replacement
        - naming the invoice it replaces passes
        - naming none is refused, and so is one stated as a credit note
        - that took over what was paid for the invoice it replaces › stating it as paid, and the
          amount due less it, passes
        - that took over what was paid for the invoice it replaces › stating ${what} is refused

<!-- END proof -->

### SC-PRIC-026 — An invoice carries the issuer and the subscriber as they were on the day it was issued

🔵 _(Superseded on 2026-10-20 by `SC-PRIC-092`.)_ 💰 The issuer's identity, its legal name and tax
identifiers, is the counterparty a contract names (`SC-AUD-020`), so an invoice takes that identity
from the copy on the contract its charges belong to, with a declared correction of that entity
applied; its address and contact details come from `config/saas.yaml` on the issue date while the
configuration names that same identity, and from the contract's copy otherwise. The subscriber's
details are copied from its record. A cancellation or replacement invoice keeps both parties of the
invoice it corrects instead (`SC-PRIC-025`). Either way a later change leaves the invoice as it was,
and a new contract takes its issuer from `config/saas.yaml`. An installation that names a different
identity while contracts with the previous one still run does not start, and names those contracts:
moving a contract to another legal entity is a transfer, not an edit of a setting, and an invoice
never asks for payment on behalf of an entity the contract was not concluded with. A correction of
the same entity, such as a misspelt name, a wrong tax identifier or a change of name that entity
went through, starts once `config/saas.yaml` declares it as one beside the values it replaces; the
settings record keeps that declaration (`SC-CFG-025`), and invoices issued afterwards carry the
corrected identity.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-092 — An invoice carries the issuer and the subscriber as they were on the day it was issued

🟢 💰 The issuer's identity, its legal name and tax identifiers, is the counterparty a contract
names (`SC-AUD-020`), so an invoice takes that identity from the copy on the contract its charges
belong to, with a declared correction of that entity applied; its address and contact details come
from `config/saas.yaml` on the issue date while the configuration names that same identity, and from
the contract's copy otherwise. The subscriber's details are copied from its record. A cancellation
invoice keeps both parties of the invoice it cancels; a replacement names the legal entity and the
subscriber of the invoice it replaces, and takes the issuer's address and contact details as an
invoice issued on its day does (`SC-PRIC-143`). Either way a later change leaves the invoice as it
was, and a new contract takes its issuer from `config/saas.yaml`. An installation that names a
different identity while contracts with the previous one still run does not start, and names those
contracts: moving a contract to another legal entity is a transfer, not an edit of a setting, and an
invoice never asks for payment on behalf of an entity the contract was not concluded with. A
correction of the same entity, such as a misspelt name, a wrong tax identifier or a change of name
that entity went through, starts once `config/saas.yaml` declares it as one beside the values it
replaces; the settings record keeps that declaration (`SC-CFG-025`), and invoices issued afterwards
carry the corrected identity.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #334

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/prisma-adapters.test.js`
    - PrismaSubscriptionContractRepository.listRunningIssuers
        - asks for the running ones, oldest first, four columns, capped
        - a contract with no issuer copy says so rather than inventing one
- `packages/cli/tests/default-doctor-checks.test.js`
    - IssuerIdentityDoctorCheck
        - a refusal is reported as the error it would be at the next start
        - an installation that records nothing is warned that nothing is compared
        - an unchanged identity says what changing it would cost
        - a declared correction is reported before the start applies it
        - the first naming, and an installation that names none
- `packages/core/tests/an-invoice-names-the-issuer-of-its-contract.test.js`
    - the issuer an invoice names
        - is the file’s, address and all, while the file names the entity the contract copied
        - is the file’s where the operator declared the change a correction of that entity
        - follows one declared correction after another back to the copy
        - stays the corrected one after the declaration has left the file
        - is the contract’s copy where nothing recorded connects it to the file’s entity
        - is the contract’s copy where the recorded change was not declared a correction
        - is the contract’s copy where the declaration names another value than the copy holds
        - is not moved by a correction of an entity the contract was not concluded with
        - is not moved by a recorded change of any other setting
        - is the contract’s copy where the file names no issuer
        - reads the copy and the file the way the start does, so a stray space is the same entity
        - reads a recorded block it cannot use as no identity rather than as a wrong one
    - the footer an invoice carries
        - is the file’s where the invoice names the entity the file names
        - is none where the invoice names the contract’s copy of another entity
        - is none where the file names no issuer
        - is a copy the file’s lines cannot change afterwards
- `packages/core/tests/an-issuer-is-the-same-entity-or-another-one.test.js`
    - the identity of an issuer
        - is the three fields a contract names it by, and nothing about how it is reached
        - reads an absent tax identifier as unknown rather than as absent
        - is nothing where the file names no issuer
        - is settled the same way on both sides, so a stray space is not another entity
        - and a declaration is settled with them
        - is the same as another when every field matches, and not otherwise
        - is exactly what `issuer.correctionOf` can name in the file
    - the copy a contract takes of the issuer
        - carries the same three fields the start compares, and the address beside them
        - never loses all three because one of them could not be read
        - does not carry the declaration, which is about the change and not the party
    - the identity a record holds
        - is read back out of the settings tree the last start wrote
        - is nothing where the tree names no issuer, or names one without a name
    - what a start finds when it compares the two
        - nothing named on either side is nothing to compare
        - a first issuer where none was recorded is the first naming, declared for nothing
        - a moved address is not a moved identity
        - a changed legal name with nothing declared is refused
        - a changed legal name declared against the recorded one is a correction
        - a tax number that was missing is declared as the nothing it replaces
        - a declaration naming a value the record does not hold covers nothing
        - a declaration covering half a change covers nothing
        - a declaration fuller than it had to be is still a declaration
        - dropping the issuer block while one is recorded is refused, declaration and all
        - a block whose name reads as nothing is refused however well it is declared
        - a declaration left in the file after its correction landed changes nothing
        - and it does not license the next change
- `packages/nest/tests/a-replacement-names-the-issuer-of-its-own-day.test.js`
    - a replacement names the issuer as the file names it on the day it is issued
        - a correction of the entity declared since: the corrected name on the replacement, the old
          one on the cancellation invoice
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - the parties an invoice names
        - are the subscriber as its record stands and the issuer the file names
        - name the issuer’s corrected identity where the operator declared the correction
        - follow the corrections in the order the record went through them, whatever the clocks said
        - name the contract’s copy where nothing recorded connects it to the file’s issuer
- `packages/nest/tests/an-operator-corrects-its-own-details.test.js`
    - a start that finds the issuer where it left it
        - names one for the first time, and says so
        - lets the address move without a word from the operator
        - carries a declared correction through, and keeps the declaration
        - lets the same declaration stay in the file afterwards
    - a start that finds another legal entity
        - does not start, and names the contracts still running under the previous one
        - names the day each contract took effect as the installation’s day
        - leaves the record exactly as the previous start left it
        - says so even where no contract is running yet
        - names a declaration that covers another change than this one
        - names a field the declaration says nothing about
        - refuses the issuer block being dropped while one is recorded
        - and refuses a nameless block however well it is declared, leaving the record
        - reads the contracts platform-wide, which needs the bypass frame
        - and the block it prints carries every issuer member the schema declares
        - names the contracts up to a limit, and how many more there are
        - does not count a contract whose term has run out
        - names a legal name that YAML would otherwise not read back
        - says which contracts carry no issuer copy rather than pretending they do
    - what the comparison needs, and what it does without
        - an installation that records nothing compares the issuer with nothing, and says so
        - a record that cannot be read stops a start that names an issuer
        - and only warns where the file names no issuer at all
        - an installation that writes no contracts at all still refuses another entity
    - what this start found stays what this start found
        - a reader afterwards is told the correction, not that nothing moved
        - and the contracts it would be weighed against are counted on request
        - and nothing is counted where no repository answers
- `packages/nest/tests/plan-catalog-loader.test.js`
    - the issuer names an entity, or the file does not load

<!-- END proof -->

(decided 2026-10-20)

### SC-PRIC-077 — An invoice carries the issuer's footer as it was on the day it was issued

🔵 _(Superseded on 2026-10-20 by `SC-PRIC-093`.)_ 💰 What a business letter of the issuer has to state
beyond the invoice's own content, such as the register court and number and the managing directors
of a GmbH, or the bank account to pay into, is named in `config/saas.yaml` as lines of text, so that
it fits any legal form. An invoice copies those lines on its issue date, as it does the issuer's
address (`SC-PRIC-026`), and its document shows them; a later change leaves the invoices issued
before as they were, and a cancellation or replacement invoice keeps the lines of the invoice it
corrects (`SC-PRIC-025`). The lines are those of the entity the file names, so an invoice that names
the contract's copy of another entity carries none rather than another company's register or
account.

_Source:_ #332 · #276

### SC-PRIC-093 — An invoice carries the issuer's footer as it was on the day it was issued

🟢 💰 What a business letter of the issuer has to state beyond the invoice's own content, such as
the register court and number and the managing directors of a GmbH, or the bank account to pay into,
is named in `config/saas.yaml` as lines of text, so that it fits any legal form. An invoice copies
those lines on its issue date, as it does the issuer's address (`SC-PRIC-092`), and its document
shows them; a later change leaves the invoices issued before as they were. A cancellation invoice
keeps the lines of the invoice it cancels, and a replacement, a letter of its own issue date,
carries the lines the file names on that day (`SC-PRIC-143`). The lines are those of the entity the
file names, so an invoice that names the contract's copy of another entity carries none rather than
another company's register or account.

_Source:_ #332 · #276 · #334 (decided 2026-10-20)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-names-the-issuer-of-its-contract.test.js`
    - the footer an invoice carries
        - is the file’s where the invoice names the entity the file names
        - is none where the invoice names the contract’s copy of another entity
        - is none where the file names no issuer
        - is a copy the file’s lines cannot change afterwards
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - the footer of an invoice
        - is the lines the file names on the issue date, and stays when the file changes after
        - is none where the file names none
        - is none where the invoice names the contract’s copy of another entity
        - is the file’s where the invoice names the issuer’s corrected identity

<!-- END proof -->

### SC-PRIC-027 — An invoice carries what the tax law of its issuer requires of it

🟡 _(Decided, not yet delivered.)_ 💰 The installation's tax adapter (`SC-PRIC-037`) names that
content, the names of the documents and the note each tax treatment needs, and checks an invoice's
content against them before its number is drawn (`SC-PRIC-072`). An invoice missing any of it draws
no number and is not issued, and the operator is shown what is missing, such as a billing address
the format rejects; once it is corrected, the invoice takes the next number then. Another country's
law is another adapter rather than an addition to one, and German law is the first (`SC-PRIC-064`).

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-invoice-is-issued.test.js`
    - an invoice that cannot be issued yet
        - waits for the subscriber’s address, draws no number, and takes the next one once it is
          complete
        - is recorded in the audit log once, however many runs find it waiting
        - is recorded in the audit log once between two runs at the same moment
        - is recorded in the audit log by the next run where the write failed
        - waits where the adapter supports no treatment for the subscriber
        - waits for what the adapter finds missing, and draws no number
        - is shown to the adapter as it would be issued
        - waits under a contract ${what}
        - keeps no other subscription waiting, however many wait before it
- `packages/nest/tests/invoices-start-only-as-configured.test.js`
    - invoices start
        - where they are wired, the file names their range and term, an adapter decides and an
          issuer is named
        - with the quarter-hourly run unless the application leaves it out
        - not where the application wires them and the file names no range or term
        - not where the file names them and the application wires none
        - not without the ${port} of their documents, which the refusal names
        - not beside an archive that would let a document it keeps be changed, naming why
        - not without a tax adapter, nor without an issuer
        - not without a payment gateway, which the refusal names
        - and no wiring nor block at all is no invoicing, and starts
- `packages/tax-de/tests/an-invoice-carries-what-german-law-requires.test.js`
    - what an invoice of an issuer in Germany has to carry
        - a complete invoice lacks nothing
        - the ${side}'s ${field}, missing or blank, is named
        - the ${side}'s second address line may be missing
        - the issuer's tax number or its VAT number — either is enough, neither is a gap
        - the reverse charge names both parties' VAT numbers, and its note
        - a standard invoice asks for no VAT number of the subscriber
        - a ${kind} invoice says why it carries no German VAT
        - an invoice without lines, or with a line nobody named, is not complete
        - every gap is named, in the order an invoice reads
    - an invoice's tax, once per rate
        - is the rate applied to the net total, not the sum of the lines’ rounded taxes
        - keeps each rate apart, the lowest first, and a discount lowers its rate’s net

<!-- END proof -->

### SC-PRIC-028 — A direct debit is announced before it is collected

🟢 💰 The invoice states the amount, the collection date and the
mandate reference, and it reaches the subscriber at least the lead time named in
`config/saas.yaml` before the collection. A collection whose date or mandate differs from what the
invoice announced, such as after the payment method was replaced or a collection is retried, is
announced again with its own date and mandate reference, the same lead time before it; that notice
stands on its own and leaves the invoice as it was issued (`SC-PRIC-143`).

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-failed-collection-is-planned-once-more.test.js`
    - a payment method that failed
        - is charged once more where funds were short or a refusal named no cause
        - is not charged again for a reason that cannot pass
        - is not charged a third time: one earlier failure with it ends its tries
        - that replaced one which failed gets its own second try
        - a withdrawn plan with it does not count as a try
        - an attempt that did not fail is not followed by another
    - the day a card is charged again
        - is ${COLLECTION_RETRY_AFTER_DAYS} days after a failure on ${failedOn}: ${expected}
    - the day a direct debit announced again is collected
        - is the lead time after its announcement where that is later than the day planned
        - is the day planned where the lead time ends before it
        - is the day planned where the lead time ends on it
        - counts the lead time across a month and a year
    - a collection the platform starts of its own
        - reaching the account on ${reaches} is ${started ? '' : 'not '}started, the due date being
          2026-02-15
    - the day a planned collection reaches the account
        - is the day planned for a card
        - is today for a card whose day planned has passed, since it is charged at once
        - is the day planned for a card planned for today
        - is the lead time after today for a direct debit announced today
        - is the day planned for a direct debit where the lead time ends before it
    - the day an invoice nothing collects by its due date makes its tenant read-only from
        - is ${from} where it is learned on ${today}, the due date being 2026-02-15
    - the day a direct debit entered or paid now is collected on
        - is the lead time the installation names after its own today
        - is fourteen days after today, in UTC, where the installation names neither
- `packages/core/tests/an-invoice-is-drawn-up-from-its-charges.test.js`
    - how an invoice is paid
        - a direct debit is collected the lead time after the issue date, the day it falls due,
          under its mandate
        - the lead time counts in the installation’s zone, across a month and a year, whatever the
          payment term
        - a card is recorded with the invoice, which falls due the payment term after the issue date
        - without a payment method the invoice is not collected and falls due the payment term after
        - an invoice that asks for ${what} is collected with nothing
        - an invoice that asks for a cent is collected
        - refuses a direct debit without the mandate reference it would have to announce
        - is what the adapter is asked to check, the due date included
- `packages/core/tests/an-invoice-row-becomes-a-record.test.js`
    - an invoice row becomes a record
        - that says how the invoice is paid, from either adapter’s row
- `packages/invoice-zugferd/tests/renders-an-invoice-the-german-adapter-accepts.test.js`
    - an issued invoice rendered by the default renderer
        - (${name}) is the file the German adapter asks for, named by its number
        - is the same bytes every time, whatever was rendered in between
        - is dated from the moment the invoice was issued, not the clock
        - of another invoice is another file, under another identifier
    - an issued invoice and its twin issued in a test operation
        - (${name}) are each refused by the German adapter as the file of the other
    - what the page says
        - the parties, the invoice’s facts, its lines and its total, labelled in German and English
        - the subscriber’s VAT id and its country by name, under the reverse charge
        - a direct debit announced with its amount, the day it is collected from and its mandate, in
          German and English
        - a card named by the last four digits of its number, and nothing more
        - the treatment’s note before how the invoice is paid, each a paragraph of its own
        - no document for a direct debit without ${what}, which its announcement names
        - nothing about a payment where the invoice is not collected
        - the footer lines and the page’s number on every page of an invoice that runs on
        - a footer line wider than the page, broken onto the next line, on every page
        - a name or an address line wider than its column, all of it, line after line
        - no footer where the invoice carries none
        - Greek and Cyrillic in their letters, a character its font has no glyph for as ?, and the
          XML as written but for what XML cannot hold
    - where the page sets its text
        - (${name}) keeps every run of text between the margins, clear of every other
        - (${name}) leaves 5 mm at least between the foot and the text above it
        - (${name}) keeps the title and the facts to their place under the prefix ${prefix}, and all
          of them
        - goes on in the next line with a following page’s heading that an application’s wider
          typeface takes past the margin
    - a figure
        - of ${amount} reads ${page} on the page and ${xml} in the XML
        - taken off at the smallest amount reads -0,01, as one unit taken back at 0.01
    - the XML it carries
        - takes a line off as one unit taken back at a price that is not negative
        - names the categories and reasons EN 16931 asks for each treatment
        - outside the scope of VAT, names no VAT id and no rate, and identifies the seller otherwise
        - of a small business with a tax number only, identifies the seller by it
        - under the reverse charge, names both VAT ids
    - a cancellation invoice
        - is titled Stornorechnung on its page and in its metadata, and no document is a Gutschrift
        - names the invoice it cancels and why, beside its facts and under its title
        - states the cancelled amounts reversed, each line naming the line it cancels, and asks for
          nothing
        - names no way of paying, whatever payment method its record still carries
        - under the reverse charge states its tax as nothing, not as minus nothing
        - carries a credit note stating the cancelled invoice’s amounts, naming it and why
    - a replacement
        - is an invoice naming the invoice it replaces and why, and each line the line it replaces
        - paid already, states what was paid and that nothing is due, and names no way of paying
        - paid in part, announces the debit of what is left alone
        - paid in part, announces the debit of what is left alone
    - a replacement that lowers a line
        - names, beside the counter-entry, the line it corrects, in the file and on the page
    - an invoice that corrects none
        - names no invoice it corrects and no reason
    - a font the application passes
        - is the one the page is set in
- `packages/nest/tests/a-failed-collection-is-tried-again.test.js`
    - a direct debit announced again, its invoice having reached the subscriber too late
        - is announced under its mandate for the lead time after, and debited on that day, not the
          minute before
        - whose announcement the mail refused is announced the next day, for the lead time after
          that day
        - that was announced without the announcement being recorded keeps the day it was told, and
          is not announced twice
    - a direct debit whose invoice reached the subscriber too late for its day
        - is announced again for the lead time after, and debited then rather than on the day it
          named
- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - a notice of a subscriber without an invoice email
        - announcing a direct debit, with no tenant left: never counts as announced, and nothing is
          collected
- `packages/nest/tests/an-invoice-is-collected.test.js`
    - a direct debit and the lead time of its announcement
        - by direct debit mailed exactly the lead time before its day is collected on that day
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - how an invoice is paid
        - a direct debit in use is announced with its mandate, collected and due fourteen days after
          the issue date
        - the lead time the file names counts instead, whatever the payment term
        - a card in use is recorded, and the invoice falls due the payment term after the issue date
        - without a payment method the invoice is not collected and falls due the payment term after
        - a direct debit without a mandate reference holds the invoice, which draws no number until
          the payment method is replaced
        - a direct debit without a mandate reference holds nothing where the invoice asks for
          nothing
        - is the payment method in use when it is issued: not the one it replaced, and a later one
          changes nothing
        - is the subscriber’s own, beside another subscriber’s
        - is collected with nothing where the invoice asks for nothing
- `packages/nest/tests/invoices-start-only-as-configured.test.js`
    - the payment methods invoices are collected with
        - are read where the file names payment accounts and the platform composes the payments
        - refuse the start where the file names payment accounts and nothing reads them
        - refuse the start where the invoices are collected and nothing records what they brought
        - refuse the start where the invoices are collected and nothing records what the subscriber
          is told
        - refuse the start where the file names payment accounts and nothing collects the invoices

<!-- END proof -->

### SC-PRIC-029 — A payment is recorded against its invoice once the gateway has confirmed it

🟢 💰 A confirmation that arrives twice records one payment, as
`SC-REG-019` already holds for sign-up. Claiming a gateway event and recording what it changes
happen in one transaction, so an attempt that fails leaves the event unclaimed and the gateway's
retry is processed rather than discarded as a duplicate. A payment is recorded once by its gateway
account and the gateway's own reference for it, whichever way it arrives, so a callback, a
reconciliation after an unanswered request (`SC-PRIC-034`) and a retry that report the same payment
under different event identifiers settle it once. An event, and a checkout session a sign-up waits
on, is identified together with the gateway account that sent it, so two accounts configured side
by side (`SC-PRIC-030`) never take one another's event for a duplicate or a payment for another's
sign-up.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-page-payment-beside-another.integration.test.js`
    - a payment made on a page takes turns with what else writes the chain, against PostgreSQL
        - a second report of the payment waits for the first, and records nothing
        - the payment first: a write-off waits, and is refused for what the payment settled
        - a write-off once the page ended: a payment there waits, and takes the entry back
        - a payment nobody reported: a write-off has it recorded first, and is refused for it
        - a payment on its way first: giving the page up waits, and leaves it to the payment
        - the payment first: a cancellation waits, and what was paid is a credit
        - a cancellation first: the payment waits, and is a credit
        - a page being opened: paying now waits, and charges nothing beside it
        - paying now first: the page waits, and finds the charge on its way
        - a page being opened: the run waits, and collects nothing beside it
        - the run first: the page waits, and finds its first collection on its way
- `packages/adapter-prisma/tests/integration/a-page-payment-beside-another.integration.test.js`
    - a payment made on a page takes turns with what else writes the chain, against PostgreSQL
        - a second report of the payment waits for the first, and records nothing
        - the payment first: a write-off waits, and is refused for what the payment settled
        - a write-off once the page ended: a payment there waits, and takes the entry back
        - a payment nobody reported: a write-off has it recorded first, and is refused for it
        - a payment on its way first: giving the page up waits, and leaves it to the payment
        - the payment first: a cancellation waits, and what was paid is a credit
        - a cancellation first: the payment waits, and is a credit
        - a page being opened: paying now waits, and charges nothing beside it
        - paying now first: the page waits, and finds the charge on its way
        - a page being opened: the run waits, and collects nothing beside it
        - the run first: the page waits, and finds its first collection on its way
- `packages/nest/tests/a-payment-is-recorded-and-a-credit-paid-out.test.js`
    - a payment the gateway confirmed
        - is recorded against its invoice by the run that collected it, settling what it owes, and
          audited once
        - reported by the gateway's callback settles the attempt at once, and the run that asks
          later records nothing more
        - reported again is a duplicate, and reported under another event changes nothing
        - for an attempt this installation does not hold, or one another account reports, records
          nothing
        - under another reference than the attempt recorded records nothing
        - whose recording fails leaves the event unclaimed, and the redelivery records it
        - whose audit entry cannot be written stays recorded
        - reported after the attempt was recorded as failed is recorded all the same, and what was
          planned after it is not sent
    - an invoice a late payment covered
        - is collected no further when the attempt beside it fails, and nobody is told of a failure
          on a paid invoice
        - has a retry whose request never reached the gateway settled rather than sent again
        - sends nothing again for a request a report settled while the gateway was asked
        - records nothing twice for a report that arrives after the run decided to send again
        - has a planned attempt withdrawn rather than sent, naming why
- `packages/nest/tests/invoices-start-only-as-configured.test.js`
    - the payment methods invoices are collected with
        - refuse the start where the invoices are collected and nothing records what they brought
- `packages/nest/tests/what-becomes-of-a-page-is-recorded.test.js`
    - a payment made on a page
        - settles its invoice, names the page and no attempt, and is audited once, without the
          address of the page
        - is recorded once where the page stood ${status}, and reported again changes nothing
        - that ran out is recorded, and leaves the page opened after it as it stands
        - with a second card after one was refused is recorded, the page open all the while
        - reported twice at the same moment is recorded once
        - of more than the invoice still owes leaves the rest as a credit
        - takes back what was written off of the invoice, as a collected one does
- `packages/payment-stripe/tests/a-payment-and-a-refund-are-reported.test.js`
    - what became of a payment intent
        - a success is reported with what Stripe received, for the attempt its key names
        - it says what was paid with, and names none SaaSiCat does not know
        - an event delivered late reports the intent as it stands now
        - a debit on its way, and a failure with its reason, are reported as they stand
        - an intent SaaSiCat did not create is not its to act on
    - a refund made in the Dashboard
        - ${status} is reported as ${reported}, with the payment it pays back
        - is read again from Stripe with its payment intent, whatever the event carried
        - of a payment SaaSiCat did not collect, or of none, is not its to act on
        - in a state Stripe does not document is refused, so Stripe delivers it again
    - a dispute of a payment
        - ${type} reports what Stripe withdrew and gave back so far, the fee left out
        - is read again from Stripe with its payment intent, and its charge's
        - naming no payment intent of its own is found through its charge
        - that withdrew nothing yet, an inquiry, is no reversal
        - of a payment SaaSiCat did not collect, or of none, is not its to act on
        - moving money in another currency than it disputes is refused, so Stripe delivers it again
- `packages/payment-stripe/tests/an-invoice-is-paid-on-stripes-page.test.js`
    - what Stripe reports about a payment on the page
        - ${status} by ${paidWith} is reported for the page, without asking about its session
        - ${name} while the page is open is no outcome
        - a second card that pays after one was refused is reported as the payment
        - a payment that arrives between the two reads is reported, not the refusal before it
        - a direct debit the bank refused, on a page that is over, failed with its reason
        - a page that ran out is reported as failed, with no payment made on it
        - an intent Stripe lists no session for ends no page, and fails no delivery
        - a collection's refusal is reported without asking about a session
        - the end of its session needs nothing: the page is asked about
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a payment is recorded, and a credit paid out
        - a database from before ends up with the schema the fragments declare, twice
        - a payment is taken once under its gateway account and reference, and another account may
          reuse the reference

<!-- END proof -->

### SC-PRIC-030 — A payment method is entered in the gateway's own form, and SaaSiCat keeps a reference

🟡 _(Decided, not yet delivered.)_ 🔒 What SaaSiCat stores is the gateway's reference and the masked
details `SC-PRIV-005` allows, never the IBAN or the card number. Adding or changing a payment
method needs the billing permission (`SC-UI-023`) and is taken in the subscriber's one live tenant
(`SC-SCOPE-012`), or, once that tenant is deleted, on the gateway's payment page for an open invoice
(`SC-ADM-062`). A reference is only meaningful to the gateway account that issued it,
the provider and the merchant account there, so each payment method and each payment records that
account. `config/saas.yaml` names the account that takes new payment methods; one that still holds
a payment method in use, an open collection, a credit to refund, a payment inside its reversal
period or a sign-up's checkout session that has neither completed nor expired stays configured
beside it with its own keys, so its callbacks, refunds and reversals keep being handled. An
installation holding such a reference to an account it no longer configures does not start, and
names what it holds. Moving a subscriber to another account, at the same provider or another, means
asking for a new payment method there.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-payment-method-row-becomes-a-record.test.js`
    - a payment method row becomes a record
        - every column is carried over as it is
        - both payment method types and both statuses are read
        - a ${column} of '${value}' stops the read, naming the row and the column
    - the columns a confirmed payment method is written with
        - are the confirmation, and nothing a caller put beside it
    - a callback a gateway adapter cannot verify
        - is recognised by its code, also from another copy of the class
- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - the start
        - is refused while a credit not paid out is held at an account the file no longer names,
          which it names
- `packages/nest/tests/a-sign-up-activates-on-a-confirmed-payment-method.test.js`
    - an open sign-up keeps its account configured
        - the start refuses while a sign-up waits at an account the configuration no longer names
        - and starts once that account is configured again
- `packages/nest/tests/a-tenant-changes-its-payment-method-through-the-gateway.test.js`
    - changing it opens the gateway form, and the confirmation replaces the one in use
        - the form opens for the subscriber, and nothing changes until the gateway confirms
        - the customer the subscriber has at that account is reused
        - a customer at another account is not handed to this one
        - without an invoice email, the gateway is given the requesting user's address
        - the confirmation makes the new payment method the one in use, and keeps the one it
          replaced
        - a confirmed payment method is told to what follows it once it is recorded, and once only
        - the gateway is answered without waiting for what follows the confirmation
        - what follows a confirmation and fails is logged, and the payment method stays recorded
        - a confirmation whose recording fails leaves the claim and the setup open for the retry
        - a return URL at another origin is refused, and neither the gateway nor a setup is touched
        - opening the form records the setup for this subscriber and this session
        - a confirmation naming another subscriber than the session was opened for changes nobody's
          payment method
        - a confirmation naming a reference another subscriber holds records nothing, and says so
          once
        - a confirmation for a session nobody opened, or for a setup already completed, records
          nothing
        - a gateway that fails to open its form is answered with SaaSiCat's code, and no setup is
          recorded
        - without an account for new payment methods the change is refused, and the gateway is not
          asked
        - an immediate confirmation the gateway fails to read answers the person with SaaSiCat's
          code
        - the development gateway replaces the payment method on the spot
    - the accounts the file names and the gateways the application binds
        - and it reads them platform-wide, which needs the bypass frame
        - a payment method in use at an account the file no longer names stops the start, and is
          named
- `packages/nest/tests/an-invoice-is-collected.test.js`
    - collecting starts
        - not while an attempt not settled is held at an account the file no longer names, which it
          names
- `packages/nest/tests/an-invoice-payable-on-a-page-is-not-collected-beside-it.test.js`
    - collecting starts
        - not while a page not settled is held at an account the file no longer names, which it
          names
        - with the pages the persistence bundle keeps, whose accounts it asks for
        - and what the gateway reports of a page the bundle keeps reaches it
- `packages/ui-vue-tenant/tests/component/a-payment-method-is-changed-in-the-providers-form.test.ts`
    - who sees the card
        - a user holding the billing permission sees the payment method in use
        - a user without it sees nothing at all, not even the heading
        - nor does anyone where the installation takes no payment methods
        - a failure to load is said, and offers no change it could not show the result of
    - what the card says
        - a subscriber without a payment method is offered to add one
        - a direct debit names its account and the mandate it is collected under
        - in German too, and a card whose network the provider did not name
    - before it is replaced
        - says a new card is charged at once and a new direct debit no earlier than the day the
          server names, as the application writes days
        - writes the day as it came where the application gives no date formatter
        - says nothing of it where the server names no day
    - changing it
        - opens the provider's form and sends the person there, back to this page
        - a form that could not be opened is said on the card, and nobody is sent anywhere

<!-- END proof -->

### SC-PRIC-031 — A returned debit or a chargeback is recorded, and what the payment settled opens again

🔵 _(Superseded on 2026-10-15 by `SC-PRIC-084`.)_ 💰 Either is recorded as a counter-entry rather than
an edit of the payment, and a report that arrives twice records one reversal. A reversal takes back
everything the payment settles when it arrives, divided across all of it: the invoice it was
collected for, or the replacement its settlement moved to under `SC-PRIC-025`, opens again by the
part the payment settled there, and the credit it became shrinks by its part; never an invoice
already cancelled. A partial reversal reduces the credit first and reopens invoices only with what
remains, so the operator is not left refunding what is owed again. Where the credit's part was
already refunded, that part is shown to the operator to reconcile. A refund is different: SaaSiCat
never initiates one (`SC-PRIC-076`), and one the operator makes in the gateway is recorded against
the credit it pays out, reopening nothing; a refund that matches no credit is shown to the operator
to reconcile. A credit the gateway can no longer refund, because the payment's gateway account is no
longer configured (`SC-PRIC-030`) or the gateway's own refund period has passed, is paid out by the
operator outside the gateway, such as by bank transfer, and the operator records that payout with
its reference against the credit; SaaSiCat still initiates nothing. What follows a reversal is
`SC-PRIC-081`'s: the invoice it reopens is unpaid like any other.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-083 — A credit is paid out by the operator, and never offset against a later invoice

🟢 💰 A credit arises where a payment brings more than its invoice
still owes, and where an invoice's total is negative, such as one carrying the unused rest a
withdrawal credits (`SC-PRIC-075`); either is recorded on the subscriber's account once. It is
never offset against a later invoice, so every invoice is collected for the amount it states. The
operator pays it out: by a refund in the gateway, recorded against the credit when the gateway
reports it — the credit the refunded payment left first, then the oldest —, or, where the gateway
can no longer refund, by a transfer the operator records with its reference (`SC-PRIC-084`). A
refund that fails or is canceled gives back what it paid out. SaaSiCat initiates neither
(`SC-PRIC-109`), and nothing is paid out beyond what a credit still owes: a payout over it is
refused, and the part of a refund that no credit takes is recorded as matching none.

_Source:_ #333 (decided 2026-10-14) · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-join-beside-another.integration.test.js`
    - a join takes turns with what else writes the rows it moves, against PostgreSQL
        - a payout first: the join waits for the credit
        - the join first: the payout waits, is refused for the subscriber joined, and is recorded
          from the earlier one
- `packages/adapter-prisma/tests/integration/a-join-beside-another.integration.test.js`
    - a join takes turns with what else writes the rows it moves, against PostgreSQL
        - a payout first: the join waits for the credit
        - the join first: the payout waits, is refused for the subscriber joined, and is recorded
          from the earlier one
- `packages/core/tests/a-payment-settles-its-invoice-and-a-credit-is-paid-out.test.js`
    - what an invoice still owes
        - is its total less what is settled against it, to the cent
        - is negative for an invoice whose total is negative
    - a payment against what its invoice owes
        - ${why}
    - what a credit still owes
        - is its amount less what refunds and payouts paid out
        - takes back what a failed refund gave back
        - never goes below nothing
    - a refund divided across the open credits
        - takes the credit the refunded payment left first, then the oldest
        - takes the oldest first where the payment left none
        - leaves what no credit takes as matching nothing, one cent included
        - skips a credit that owes nothing
        - orders credits of one moment by id, so both adapters divide alike
    - a payment row
        - is written for the subscriber its invoice names, with the amount as written
        - reads back from either adapter’s amount
        - refuses an amount that is none
    - what brought a payment
        - reads back as the attempt or as the page
        - refuses a row that names both, or neither
        - is written as the one of the two the payment names, the other empty
        - is not written where it names both, or neither
    - a settlement row
        - a payment and a reinstatement take their amount off what the invoice owes
        - a reversal adds its amount back to what the invoice owes
        - of a kind this release does not know stops the read
    - a credit row
        - reads back with the one place it comes from
        - naming two places or none stops the read
    - a credit entry row
        - of a payout carries its reference, its day and who recorded it, and no refund
        - reads the day back from a Prisma date
        - of a refund names the refund and its reference at the gateway, and its failure gives the
          same amount back
        - a payout naming a refund, or a refund entry naming none, stops the read
        - of a kind this release does not know stops the read
    - a refund row
        - is written against the payment it pays back, for that payment’s subscriber
        - first seen as failed or canceled is written as ended
        - reads back, and an end that does not fit its status stops the read
- `packages/nest/tests/a-payment-is-recorded-and-a-credit-paid-out.test.js`
    - a refund the operator made in the gateway
        - is recorded against the credit its payment left, once, and audited
        - beyond what the subscriber is owed is recorded, and what matches nothing is a case to
          reconcile, audited
        - that fails gives back what it paid out, once
        - of an attempt this installation does not hold, or another account sent, records nothing
          and is not refused
        - of a payment not recorded yet is refused, so the gateway delivers it again once it is
    - an invoice whose total is negative
        - is credited to its subscriber once, by the run after it was issued
- `packages/nest/tests/an-operator-reads-and-pays-out-a-credit.test.js`
    - the operator reads a subscriber's credits
        - the oldest first, each named by the invoice it comes from, with what is open
        - of a subscriber there is not are refused, by code
        - a refund paid out of a credit is shown with its reference at the gateway
    - a payout the operator records
        - is written against the credit, with its reference and who recorded it, up to what is open
        - beyond what the credit still owes names what is open as an amount of its currency
        - beyond what the credit still owes is refused, naming what is open, and nothing is written
        - of another subscriber's credit is refused as one that does not exist
        - of a credit a join moved while the payout waited for it is refused for the subscriber
          joined, and nothing is written
        - from the record of a subscriber joined before it was read is refused as every change of
          one is, and nothing is written
        - on a day still to come in the installation’s zone is refused, and today is not
- `packages/nest/tests/what-becomes-of-a-page-is-recorded.test.js`
    - money given back of a payment made on a page
        - as a refund is taken from the credit it left
- `packages/payment-stripe/tests/a-payment-and-a-refund-are-reported.test.js`
    - a refund made in the Dashboard
        - ${status} is reported as ${reported}, with the payment it pays back
        - is read again from Stripe with its payment intent, whatever the event carried
        - of a payment SaaSiCat did not collect, or of none, is not its to act on
        - in a state Stripe does not document is refused, so Stripe delivers it again
- `packages/payment-stripe/tests/an-invoice-is-paid-on-stripes-page.test.js`
    - money paid on the page that goes back
        - a refund names the page's key
- `packages/ui-vue/tests/component/an-operator-pays-out-a-credit.test.ts`
    - the subscriber's record shows its credits
        - where each comes from, what was paid out and what is open, the oldest first
        - offers a payout only for a credit with something open
        - without the capabilities, shows nothing and reads nothing, and offers no payout with the
          view alone
    - a payout the operator records in the record
        - opens with what is open, is sent once a reference names it, with the second factor
        - is dated today in the installation's time zone, read again each time the dialog opens
        - more than is open cannot be sent
    - the payout the form describes
        - is what is open, a reference and a note trimmed, an empty note as none
- `packages/ui-vue/tests/subscriber-credits-resource.test.js`
    - subscribersResource.credits
        - asks for the subscriber's credits, with its id escaped
        - an answer with no credits is an error, not a subscriber with none
    - subscribersResource.recordPayout
        - posts the payout against the credit, both escaped, with the second factor
- `packages/ui-vue/tests/use-subscriber-credits.test.js`
    - the credits of a subscriber
        - are read where the platform serves them
        - are neither read nor offered where it does not, and a payout only with both
    - a payout
        - is recorded behind the second factor, announced, and the credits read again
        - where the operator steps back from the second factor records nothing and answers null
        - that fails rejects, so the dialog keeps the form, and announces nothing
        - belongs to the subscriber it was asked on, even if the page moved on meanwhile

<!-- END proof -->

### SC-PRIC-084 — A returned debit or a chargeback is recorded, and what the payment settled opens again

🟢 💰 Either is recorded as a counter-entry rather than an edit of the payment, and a report that
arrives twice records one reversal. A reversal takes back what the payment brought, the credit
first, so the operator is not left refunding what is owed again: the credit the payment left
shrinks by what is still open of it; the part of that credit already refunded or paid out is shown
to the operator to reconcile (`SC-ADM-039`); and only what remains opens again the invoices the
payment settles, each by no more than the payment settles there. A refund is different: SaaSiCat
never initiates one (`SC-PRIC-109`), and one the operator makes in the gateway is recorded against
the credit it pays out, reopening nothing; the part of a refund that no credit takes is shown to the
operator to reconcile. A credit the gateway can no longer refund — its own refund period has
passed, or the account at the provider refunds no more — is paid out by the operator outside the
gateway, such as by bank transfer, and the operator records that payout with its reference against
the credit (`SC-PRIC-083`); SaaSiCat still initiates nothing. What follows a reversal is
`SC-PRIC-129`'s, and a reversal the gateway takes back is `SC-PRIC-086`'s.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #333

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/a-reversal-takes-its-turn-in-statements.test.js`
    - a reversal
        - takes the turn of every invoice its payment settles, in one order, then the credits, then
          its own row
        - of a payment this installation does not hold, holds and writes nothing
        - in another currency than its payment, is refused before anything is held
        - held under its reference against another payment, is refused
        - is found by its id, and none by another
    - the cases to reconcile
        - the open ones are read the oldest first, a page at a time, for one subscriber where named
        - the closed ones are read without a cursor in one statement
        - one is closed only where it is still open, and one closed before or unknown is answered as
          such
    - what the credits and invoices read
        - what each invoice owes is read in three statements, and nothing is asked for none
        - the accounts holding credits are asked with the kinds that give back
- `packages/adapter-prisma/tests/a-reversal-is-written-in-its-payments-turn.test.js`
    - a reversal
        - takes the turn of every invoice its payment settles, in one order, then the credits, then
          its own row
        - takes the open credit first, then opens the invoice, and writes its totals on its row
        - reported again unchanged, writes nothing but the row it skips
        - grown since the last report, writes only what grew
        - meeting a credit already paid out and going beyond the payment, opens one case
        - takes a credit another payment for the same invoice left before it opens the invoice
        - of a payment this installation does not hold, writes nothing
        - in another currency than its payment, is refused before anything is held
        - held under its reference against another payment, is refused
    - a reversal given back
        - in full, gives back what it took of the credit, settles the invoice again, and only once
        - closes the case it opened first, as SaaSiCat and saying why
        - after the invoice was paid again, leaves what it no longer owes as a credit from the
          reversal
    - the cases to reconcile
        - are read open or closed, the oldest first, a page after the case it names
        - one is closed with the operator’s note once, and an unknown one is answered as such
        - a refund’s part no credit takes opens one, once, and its failure closes it
    - what the credits and invoices read
        - what each invoice owes is read in three statements, and nothing is asked for none
        - a reversal is found by its id, and none by another
        - the accounts holding credits are asked with the kinds that give back, and read as texts
        - an invoice that owes less than nothing becomes a credit of its own, once
- `packages/core/tests/a-payment-settles-its-invoice-and-a-credit-is-paid-out.test.js`
    - a settlement row
        - a reversal adds its amount back to what the invoice owes
- `packages/core/tests/a-reversal-takes-a-payment-back.test.js`
    - what a reversal takes back of what its payment brought
        - without a credit, the invoices it settles, the oldest first
        - the credit first: its open part, then the invoice with the rest
        - a partial reversal no larger than the credit shrinks the credit alone
        - several credits of the payment are taken in the order given, each up to what of it is left
        - what of each of them is paid out is told apart, and matches nothing
        - why
        - the part of the credit already paid out matches nothing
        - takes from what of the credit an earlier reversal left
        - what goes beyond everything the payment brought matches nothing
        - passes over an invoice it already opened in full
        - counts in cents, not in binary fractions
- `packages/core/tests/an-invoice-is-corrected-by-a-cancellation.test.js`
    - the credits a payment left, once a cancellation left one more
        - are its own, its surplus and its share alike
        - are taken by a reversal the earliest first, what its reversals took counted against them
          in that order
        - are what a refund of the payment pays back first, the oldest of them first
- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - a reversal the gateway reports
        - opens the invoice again, marks the attempt reversed, and is recorded and audited once
        - that only shrinks a credit leaves the attempt and the invoice as they were
        - of an attempt this installation does not hold records nothing
        - of a payment not recorded yet is refused, and recorded when the gateway delivers it again
        - that meets a credit already refunded opens a case, audited for the operator
- `packages/nest/tests/what-becomes-of-a-page-is-recorded.test.js`
    - money given back of a payment made on a page
        - as a refund is taken from the credit it left
        - as a reversal opens the invoice again, once, and leaves the page as paid
        - as a reversal opens what was paid of an invoice whose rest is written off, and leaves that
          so
        - of a payment not recorded yet is refused, and recorded when it is delivered again
- `packages/payment-stripe/tests/a-payment-and-a-refund-are-reported.test.js`
    - a dispute of a payment
        - ${type} reports what Stripe withdrew and gave back so far, the fee left out
        - is read again from Stripe with its payment intent, and its charge's
        - naming no payment intent of its own is found through its charge
        - that withdrew nothing yet, an inquiry, is no reversal
        - of a payment SaaSiCat did not collect, or of none, is not its to act on
        - moving money in another currency than it disputes is refused, so Stripe delivers it again
- `packages/payment-stripe/tests/an-invoice-is-paid-on-stripes-page.test.js`
    - money paid on the page that goes back
        - a chargeback names the page's key
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a payment is recorded, and a credit paid out
        - a database the first version of it left gains the reversals and the cases, twice
        - a reversal is taken once under its gateway account and reference

<!-- END proof -->

(decided 2026-10-14 and 2026-10-15)

### SC-PRIC-085 — A reversal is told, and the payment method it reversed collects nothing again

🔵 _(Superseded on 2026-11-09 by `SC-PRIC-102`.)_ 💰 A reversal that opens an invoice again is told
to the subscriber at the invoice email, once: which invoice is open again and by how much, and
what follows. Nothing is collected again with the payment method the reversed payment was made
with — a direct debit collected again within the weeks a bank honours a return without question
comes back the same way, and charging a card again after a chargeback counts against the operator
—, so the notice asks the subscriber to replace it; where another payment method is already in
use, the invoice is collected with that one, as after a failure that asks for a replacement
(`SC-PRIC-080`). A reversal that only shrinks a credit opens nothing and tells nobody. An invoice
left open is unpaid like any other (`SC-PRIC-104`).

_Source:_ #333 (decided 2026-10-14)

### SC-PRIC-086 — A dispute won takes its reversal back, and what was paid meanwhile becomes a credit

🟢 💰 Where the gateway gives back what a reversal withdrew — a card dispute decided for the
operator —, the reversal is taken back part for part, once however often it is reported: the
credit it shrank is owed again, the cases it opened to reconcile are closed, saying why, and the
invoices it opened again are settled again as far as they still owe. What one of them no longer
owes, because the subscriber paid it meanwhile, becomes a credit on the subscriber's account
(`SC-PRIC-083`). A returned direct debit and a dispute lost are final, and nothing takes them back.

_Source:_ #333 (decided 2026-10-14)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/a-reversal-is-written-in-its-payments-turn.test.js`
    - a reversal
        - takes the turn of every invoice its payment settles, in one order, then the credits, then
          its own row
        - takes the open credit first, then opens the invoice, and writes its totals on its row
        - reported again unchanged, writes nothing but the row it skips
        - grown since the last report, writes only what grew
        - meeting a credit already paid out and going beyond the payment, opens one case
        - takes a credit another payment for the same invoice left before it opens the invoice
        - of a payment this installation does not hold, writes nothing
        - in another currency than its payment, is refused before anything is held
        - held under its reference against another payment, is refused
    - a reversal given back
        - in full, gives back what it took of the credit, settles the invoice again, and only once
        - closes the case it opened first, as SaaSiCat and saying why
        - after the invoice was paid again, leaves what it no longer owes as a credit from the
          reversal
    - the cases to reconcile
        - are read open or closed, the oldest first, a page after the case it names
        - one is closed with the operator’s note once, and an unknown one is answered as such
        - a refund’s part no credit takes opens one, once, and its failure closes it
    - what the credits and invoices read
        - what each invoice owes is read in three statements, and nothing is asked for none
        - a reversal is found by its id, and none by another
        - the accounts holding credits are asked with the kinds that give back, and read as texts
        - an invoice that owes less than nothing becomes a credit of its own, once
- `packages/core/tests/a-reversal-takes-a-payment-back.test.js`
    - what the gateway gives back of a reversal
        - in full: the unmatched part, the credit, and the invoice settled again
        - in part: the unmatched part first, as Stripe gives back a refunded part
        - what an invoice paid meanwhile no longer owes becomes a credit
        - an invoice paid in part is settled as far as it owes, and the rest is a credit
        - an invoice owing the subscriber is settled by nothing
        - what goes beyond everything the reversal took is taken by nothing
- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - a reversal the gateway gives back
        - after the invoice was paid again leaves that payment as a credit, audited
        - closes the cases it opened, audited as closed because the money came back
- `packages/nest/tests/what-becomes-of-a-page-is-recorded.test.js`
    - a payment made on a page
        - of more than the invoice still owes leaves the rest as a credit
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - an invoice is corrected by a cancellation invoice
        - a reversal given back before records what of that covered its cases, once
- `packages/ui-vue/tests/component/an-operator-reconciles-what-matched-nothing.test.ts`
    - the subscriber's payments in its record
        - a credit a reversal given back left names the reversal

<!-- END proof -->

### SC-PRIC-087 — A credit left for the same invoice covers what a reversal would open again

🟢 💰 Where a reversal would open an invoice again (`SC-PRIC-084`) and another payment collected
for that invoice left a credit that is still open — a payment that arrived late, while a later
attempt paid the invoice as well —, that credit covers what the reversal would open, the oldest
such credit first and no more than the reversal would open: the invoice stays settled by money
collected for it, and only what remains opens it again. The credit the reversed payment left still
goes first; its part already paid out, and whatever goes beyond everything the payment brought,
still match nothing. This is no offset against a later invoice, which a credit never is
(`SC-PRIC-083`). What the gateway gives back of the reversal gives back what it took of those
credits as well (`SC-PRIC-086`).

_Source:_ #333 (decided 2026-10-15)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/a-reversal-is-written-in-its-payments-turn.test.js`
    - a reversal
        - takes the turn of every invoice its payment settles, in one order, then the credits, then
          its own row
        - takes the open credit first, then opens the invoice, and writes its totals on its row
        - reported again unchanged, writes nothing but the row it skips
        - grown since the last report, writes only what grew
        - meeting a credit already paid out and going beyond the payment, opens one case
        - takes a credit another payment for the same invoice left before it opens the invoice
        - of a payment this installation does not hold, writes nothing
        - in another currency than its payment, is refused before anything is held
        - held under its reference against another payment, is refused
    - a reversal given back
        - in full, gives back what it took of the credit, settles the invoice again, and only once
        - closes the case it opened first, as SaaSiCat and saying why
        - after the invoice was paid again, leaves what it no longer owes as a credit from the
          reversal
    - the cases to reconcile
        - are read open or closed, the oldest first, a page after the case it names
        - one is closed with the operator’s note once, and an unknown one is answered as such
        - a refund’s part no credit takes opens one, once, and its failure closes it
    - what the credits and invoices read
        - what each invoice owes is read in three statements, and nothing is asked for none
        - a reversal is found by its id, and none by another
        - the accounts holding credits are asked with the kinds that give back, and read as texts
        - an invoice that owes less than nothing becomes a credit of its own, once
- `packages/core/tests/a-reversal-takes-a-payment-back.test.js`
    - what credits other payments for the same invoice left cover of a reversal
        - they cover what would open the invoice again, the oldest first
        - why
        - come after the credit the payment itself left
        - do not cover the part of that credit already paid out, nor what goes beyond the payment
        - one with nothing open is passed over
        - they cover the invoices in the order given
- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - a payment that arrived late while the attempt beside it paid the invoice too, reversed
        - is covered by the credit the other payment left, and nobody is told

<!-- END proof -->

### SC-PRIC-088 — Reversals of an invoice end alike in any order, and it is collected again

🔵 _(Superseded on 2026-10-19 by `SC-PRIC-090`.)_ 💰 Where a payment whose credit covered another
reversal of its invoice (`SC-PRIC-087`) is reversed itself, the cover is lifted before anything
else: the earlier reversal opens the invoice by what the credit covered, as it would have without
the credit, and the later one takes the credit as its own. Two reversals of one invoice's payments
therefore end alike whatever order the gateway reports them in. Where a reversal leaves an invoice
owing — itself, or through a cover it lifted —, every attempt of that invoice that succeeded is
marked reversed beside the attempt whose payment was taken back: none of them settles the invoice
any more, and one that succeeded would keep every other attempt from being made. Its payment method
collects that invoice no more either, even where its payment was paid out rather than reversed
(`SC-PRIC-102`), and the subscriber is told once.

_Source:_ #333 (decided 2026-10-15)

### SC-PRIC-090 — Reversals of an invoice end alike in any order, and it is collected again

🟢 💰 Where a payment whose credit covered another reversal of its invoice (`SC-PRIC-087`) is
reversed itself, the cover is lifted before anything else, and the later reversal takes the credit
as its own. The earlier one then takes what the credit covered as it would have without that
credit, as everything stands when the cover is lifted (`SC-PRIC-084`): the credits its own payment
left first — its share of a cancelled invoice that the replacement did not take among them
(`SC-PRIC-143`) —, then the open credits other payments left for its invoice, and only then the
invoice of its chain that payment still settles — the replacement, where its invoice was cancelled
—, which it opens again by no more than that. What goes beyond all of them, such as a credit of its
payment already paid out, is a case to reconcile. Two reversals of one invoice's payments therefore
end alike whatever order the gateway reports them in, and whether the invoice was cancelled between
them. The one exception is a credit of the earlier payment that covered a third reversal in turn:
the lift does not lift that cover again, and what reaches it is a case as well. Where a reversal
leaves an invoice owing — itself, or through a cover it lifted —, every attempt of that invoice
that succeeded is marked reversed beside the attempt whose payment was taken back: none of them
settles the invoice any more, and one that succeeded would keep every other attempt from being
made. Its payment method collects that invoice no more either, even where its payment was paid out
rather than reversed (`SC-PRIC-129`), and the subscriber is told once.

_Source:_ #333 (decided 2026-10-15) · #334

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-reversal-takes-a-payment-back.test.js`
    - the covers a credit gave other reversals
        - are what reversals other than its own payment's took of it and still hold, in the order
          given
        - why
        - are reached only by what the withdrawal takes of the credit beyond its open part, the
          first first
        - are reached only by what was taken beyond the open part of the credit that gave them
        - given back, return to the payment's own credit first, then the others, the oldest first
- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - two payments of one invoice, both no longer there
        - ${what}: both attempts reversed, told once, collected with a new card only
        - a cover lifted that a third payment’s credit takes again opens nothing, and leaves both
          attempts standing
        - a lifted cover that meets a credit of its payment already paid out is the covered
          reversal’s case, and audited as its
        - a failure followed up before the reversal holds no later direct debit back
        - a failure on the reversed card holds no direct debit back once the reversal was told

<!-- END proof -->

### SC-PRIC-032 — No contract is frozen and no invoice issued before the subscriber's identity is complete

🟢 💰 The identity is the legal name, the billing address and the
tax identifiers. Sign-up asks for it before the tenant is activated. A subscriber created
another way is asked for what is missing before its subscription becomes a paid one, which is
when its contract is frozen (`SC-SPEC-005`, `SC-AUD-020`); until then the operator sees the
subscription waiting and why, because a party copied onto a contract incomplete cannot be
completed afterwards.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-invoice-is-issued.test.js`
    - an invoice that cannot be issued yet
        - waits for the subscriber’s address, draws no number, and takes the next one once it is
          complete
        - is recorded in the audit log once, however many runs find it waiting
        - is recorded in the audit log once between two runs at the same moment
        - is recorded in the audit log by the next run where the write failed
        - waits where the adapter supports no treatment for the subscriber
        - waits for what the adapter finds missing, and draws no number
        - is shown to the adapter as it would be issued
        - waits under a contract ${what}
        - keeps no other subscription waiting, however many wait before it

<!-- END proof -->

### SC-PRIC-033 — An invoice interrupted in archiving keeps its number and is never issued twice

🟢 💰 Its content has passed the tax adapter's check before the
number is drawn (`SC-PRIC-027`), so what can still fail afterwards is rendering or archiving the
document rather than the invoice itself. The invoice and its number are written in one transaction,
and the rendered document is then archived under that number, which makes a repeated attempt the
same write rather than a second document. Until the archive confirms, the invoice is neither sent
nor offered for download, the register shows it as awaiting its document (`SC-ADM-042`), and an
attempt that fails is retried; it never draws a new number for the same charges (`SC-PRIC-097`,
`SC-PRIC-072`).

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-invoice-document-is-archived-and-mailed.test.js`
    - an invoice interrupted in archiving
        - before the archive took the file is neither offered nor mailed, and the next run archives
          the same file
        - after the archive took the file is confirmed by the next run as kept, whatever the
          renderer makes since
        - confirmed by another run in between is not counted as archived by this one
        - holds up no other invoice, and a renderer that does not answer counts as interrupted
        - is archived by a run however many pages of invoices wait before it
    - the quarter-hourly run
        - issues an invoice, archives it and mails it in one run
        - whose archiving fails still mails, and the next run archives again

<!-- END proof -->

### SC-PRIC-034 — A collection retried after an unanswered request never charges twice

🟢 💰 An invoice has at most one active collection attempt, claimed
atomically in the database before any request reaches the gateway, so two workers that find the
same invoice open do not both collect it. Asking the gateway to collect an invoice carries a key
that stays the same for that invoice and attempt across every retry, so a request whose answer was
lost is repeated as the same request rather than a second charge. A result that stays uncertain is
reconciled with the gateway before anything is retried under a new key. An attempt is marked as
submitted in the invoice's turn (`SC-PRIC-036`) before its request leaves, so a cancellation never
meets an attempt that is about to be sent without knowing it. Deduplicating the gateway's callbacks
(`SC-PRIC-029`) covers the other direction.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/an-attempt-is-written-in-the-invoices-turn.test.js`
    - starting an attempt
        - locks the invoice, reads its attempts, then writes the first one as submitted, without a
          conflict raised
        - writes no first attempt where one is ${status.toLowerCase()}
        - writes none where another invoice of its chain holds it back
        - answers no attempt where the insert met one, and refuses an invoice that does not exist
        - writes none for an invoice that owes nothing, reading no attempt
    - planning an attempt
        - locks the invoice, reads its attempts, then writes the next one as planned for its day
        - writes nothing where another attempt came after the one it follows
        - an announcement is written only to a planned attempt not announced yet
        - a planned attempt is taken up as sent, or withdrawn, in the invoice’s turn and only while
          it is planned
        - what follows a failure is recorded only once, and only for a failure
    - settling and taking on an attempt
        - an outcome is written only to an attempt not settled, and says whether it was
        - a hold is taken only where the last one is older than the lease
    - reading
        - the invoices due are mailed, with a payment, on or before their date, and without an
          attempt
        - the attempts not settled are the submitted ones past the lease and the pending ones past
          the hour
        - the planned attempts are listed by id
        - the failed attempts not followed up are listed by id
        - the invoices another payment method can collect are read by their last attempt and the one
          in use
        - the accounts in use are those of attempts not settled, each once
        - an attempt reads back as a record, by id and with its invoice’s others, the first first
- `packages/core/tests/a-collection-attempt-row-becomes-a-record.test.js`
    - the key of a collection attempt
        - names the invoice and the attempt, the same however often it is asked for
        - counts from 1: ${attempt} is refused
    - a second try
        - can pass where funds were short or a refusal named no cause, and nowhere else
    - an attempt row
        - is written as submitted, under its key, with the amount as two-place text
        - planned is written for its day, with nothing sent and nothing held
        - planned reads back with its day, from a Prisma date or a Drizzle text
        - withdrawn before it left reads back without a moment it was sent at
        - reads back from either adapter’s shape: a numeric string, or a Prisma decimal
        - refuses ${what}
        - refuses ${what}
        - one that left is read as sent, and a planned one is refused as such
    - the attempt an invoice’s turn writes
        - is numbered after the last, from 1
        - is the first only where the invoice has none, whatever became of an earlier one
        - is planned after the attempt it follows, where none is open or succeeded
        - is not planned from attempts read before another came
    - an outcome
        - collected settles the attempt at its moment, with the gateway’s reference
        - on its way leaves it open
        - failed settles it with the reason and the gateway’s code
- `packages/nest/tests/an-invoice-is-collected.test.js`
    - an invoice that reached the subscriber
        - by card is collected at once, through the account its payment method is held at, under its
          attempt key
        - is collected once: a second run, and one running beside the first, send nothing more
        - not yet mailed is not collected
        - by direct debit is collected from the day it announced, not the day before
    - a failed collection
        - is recorded with its reason and the gateway’s code, and written to the audit log once
    - a request whose answer was lost
        - stays submitted, and no run sends anything for it while the lease holds
        - is not taken on within the lease by a run called for a later moment than the clock’s
        - is taken on once the clock is past the lease, by a run called for an earlier moment
        - is asked about once the lease has passed, and what the gateway made is recorded, with
          nothing sent again
        - found by two runs after the lease is taken on by one: it asks, and the other sends nothing
        - that never reached the gateway is sent again once the lease has passed: the same request
          under the same key
        - whose gateway does not answer in time counts as unanswered, and the next run after the
          lease asks
        - whose answer arrived and could not be recorded is asked about later, and charged once
        - whose gateway cannot be asked stays as it is, and is asked again after the next lease
    - a direct debit on its way
        - is asked about once an hour, and settled by what the gateway says
        - that the gateway holds nothing of is left on its way, and nothing is sent again
- `packages/payment-stripe/tests/an-invoice-is-collected-off-session.test.js`
    - an invoice is collected off session
        - as a payment intent confirmed for the payment method it announced, under the attempt key
        - a direct debit is on its way until the bank settles it
        - the same attempt sent again is the same request, under the same key
    - a refusal is a failure with its reason
        - ${what}
    - an answer that says nothing about a charge is thrown, so the attempt is asked about later
        - ${what}
        - a conflict is thrown by its status where the library classes it as ${what}
    - what became of an attempt is asked of Stripe
        - by its key among the customer’s intents created since an hour before it was submitted
        - nothing under its key: the request never arrived
        - by its reference where an answer named one: a direct debit the bank refused names the
          charge’s code
        - a card the bank refused is named by its decline code, not by the charge’s
        - a direct debit to an account the bank does not know names an unusable payment method
        - an intent under its reference that carries another attempt is not taken for it
    - the currency
        - one Stripe takes ${what}, as ${currency}, is refused before anything is collected in it
        - an invoice in another currency than the account’s is refused without a request

<!-- END proof -->

### SC-PRIC-079 — An invoice is collected once it has reached the subscriber

🔵 _(Superseded on 2026-10-14 by `SC-PRIC-082`.)_ 💰 An invoice that names the payment method it is
collected with (`SC-PRIC-028`) is collected through the gateway account that payment method is held
at once it was handed to the mail: by card at once, by direct debit from the collection date it
announced. It is collected only as it announced it. Where the subscriber's payment method in use is
another than the invoice named, or the invoice reached the subscriber less than the lead time before
the date its direct debit announced, it is not collected and waits, and the operator is shown why.
Collecting is the fourth step of the quarter-hourly run that issues, archives and mails invoices, so
nothing is collected before the subscriber was sent what it is collected for.

_Source:_ #333 (decided 2026-10-13: collected at once, by the same run) · #276

### SC-PRIC-080 — A failed collection is tried once more, and the subscriber is told of every failure

🔵 _(Superseded on 2026-11-09 by `SC-PRIC-101`.)_ 💰 A collection that fails is told to the
subscriber at their invoice email, with the invoice, the amount, the reason and what follows.
Where the reason can pass — funds short, or a refusal that gives no cause — the same payment
method is charged once more: a card seven days after the failure, a direct debit on the day its
new announcement names, which is seven days after the failure at the earliest and the lead time
after the announcement reached the subscriber (`SC-PRIC-028`). A second failure of the same
payment method, and a failure for a reason that cannot pass, is not tried again: the subscriber is
asked to replace the payment method, and the replacement collects the invoice (`SC-PRIC-099`). A
gateway tries nothing again of its own. The invoice stays as it was issued, its due date included
(`SC-PRIC-046`).

_Source:_ #333 (decided 2026-10-13 and 2026-10-14) · #276

### SC-PRIC-082 — An invoice is collected as it, or an announcement after it, says

🔵 _(Superseded on 2026-11-09 by `SC-PRIC-099`.)_ 💰 An invoice that names the payment method it is
collected with (`SC-PRIC-028`) is collected through the gateway account that payment method is held
at once it was handed to the mail: by card at once, by direct debit from the collection date it
announced. Where the subscriber's payment method in use is another than the invoice named, the
invoice is collected with the one in use: a card at once, a direct debit from the date a new
announcement names (`SC-PRIC-028`); so is an invoice that could not be collected (`SC-PRIC-080`)
once its payment method is replaced. A direct debit whose invoice reached the subscriber less than
the lead time before the date it announced is announced again rather than collected early. Without a
payment method in use nothing is collected, and the operator is shown why. Collecting is the fourth
step of the quarter-hourly run that issues, archives and mails invoices, so nothing is collected
before the subscriber was sent what it is collected for.

_Source:_ #333 (decided 2026-10-13 and 2026-10-14) · #276

### SC-PRIC-099 — An invoice is collected as it says, and an entered payment method collects it

🔵 _(Superseded on 2026-12-22 by `SC-PRIC-127`.)_ 💰 An invoice that names the payment method it is
collected with (`SC-PRIC-028`) is collected through the gateway account that payment method is held
at once it was handed to the mail: by card at once, by direct debit from the collection date it
announced. Where the subscriber's payment method in use is another than the invoice named, the
invoice is collected with the one in use: a card at once, a direct debit from the date a new
announcement names (`SC-PRIC-028`). A direct debit whose invoice reached the subscriber less than
the lead time before the date it announced is announced again rather than collected early. A payment
method the subscriber enters collects every invoice still open that was handed to the subscriber —
one that could not be collected (`SC-PRIC-101`) and one issued while no payment method was in use
included — as the invoice says: from the day it named, or at once where that day has passed, so
replacing a payment method early brings no payment forward; paying now is what does (`SC-PRIC-100`).
An invoice whose collection is on its way is left to it, and a payment method a payment was taken
back on collects nothing again (`SC-PRIC-102`). Without a payment method in use nothing is
collected, and the operator is shown why. Collecting is the fourth step of the quarter-hourly run
that issues, archives and mails invoices, so nothing is collected before the subscriber was sent
what it is collected for.

_Source:_ #333 (decided 2026-10-13 and 2026-10-14) · #276 · #337 (decided 2026-11-09)

### SC-PRIC-127 — An invoice is collected as it says, and no other way while a page can still pay it

🟢 💰 An invoice that names the payment method it is collected with (`SC-PRIC-028`) is collected
through the gateway account that payment method is held at once it was handed to the mail: by card
at once, by direct debit from the collection date it announced. Where the subscriber's payment
method in use is another than the invoice named, the invoice is collected with the one in use: a
card at once, a direct debit from the date a new announcement names (`SC-PRIC-028`). A direct debit
whose invoice reached the subscriber less than the lead time before the date it announced is
announced again rather than collected early. A payment method the subscriber enters collects every
invoice still open that was handed to the subscriber — one that could not be collected
(`SC-PRIC-101`) and one issued while no payment method was in use included — as the invoice says:
from the day it named, or at once where that day has passed, so replacing a payment method early
brings no payment forward; paying now is what does (`SC-PRIC-128`). An invoice whose collection is
on its way is left to it. An invoice that can be paid on a page at the gateway, or whose payment
there is on its way, is collected no other way until that page is over, and neither is an invoice it
replaced or one that replaces it, since a payment on the page settles whichever of them stands: a
collection whose day comes meanwhile, and one with a payment method entered meanwhile, wait until
then. A payment method a payment was taken back on collects nothing again (`SC-PRIC-129`). Without a
payment method in use nothing is collected, and the operator is shown why. Collecting is the fourth
step of the quarter-hourly run that issues, archives and mails invoices, so nothing is collected
before the subscriber was sent what it is collected for.

_Source:_ #333 (decided 2026-10-13 and 2026-10-14) · #276 · #337 (decided 2026-11-09) · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-failed-collection-is-tried-again.test.js`
    - a payment method that replaced the one an invoice named, or the one that failed
        - before the invoice is collected, a card in use instead of its direct debit is charged on
          the day it named
        - before the invoice is collected, a direct debit in use instead of its card is announced
          and debited the lead time after
        - after a failure that cannot pass, the replacement collects the invoice
        - a failure learned after the payment method was replaced is followed by the replacement at
          once, as the subscriber is told
        - past the due date, one entered before the refusal was learned collects nothing of its own,
          and one entered after it was told does
        - while a second charge is planned, the plan is withdrawn and the replacement charged
          instead
        - no payment method in use: the invoice waits, and the audit log says so once
        - a direct debit without a mandate reference is not announced, and waits
    - a direct debit whose invoice reached the subscriber too late for its day
        - is announced again for the lead time after, and debited then rather than on the day it
          named
- `packages/nest/tests/a-tenant-changes-its-payment-method-through-the-gateway.test.js`
    - changing it opens the gateway form, and the confirmation replaces the one in use
        - a confirmed payment method is told to what follows it once it is recorded, and once only
        - the gateway is answered without waiting for what follows the confirmation
        - what follows a confirmation and fails is logged, and the payment method stays recorded
- `packages/nest/tests/an-invoice-is-collected.test.js`
    - an invoice that reached the subscriber
        - by card is collected at once, through the account its payment method is held at, under its
          attempt key
        - is collected once: a second run, and one running beside the first, send nothing more
        - not yet mailed is not collected
        - by direct debit is collected from the day it announced, not the day before
    - the quarter-hourly run
        - issues, archives, mails and collects an invoice by card in one run
        - whose collection fails says so and leaves the next run to try again
- `packages/nest/tests/an-invoice-payable-on-a-page-is-not-collected-beside-it.test.js`
    - the run, beside a page the invoice can be paid on
        - collects nothing while the page is ${status}
        - collects the invoice once the page is ${status}
        - collects the invoice once a direct debit made on the page was refused
        - sends a direct debit whose day has come only once the page is over
        - decides and tells what follows a failure only once the page is over
        - announces no direct debit planned before the page was opened, until the page is over
        - collects no replacement of a cancelled invoice while a page of the cancelled one is open
        - collects with a payment method entered meanwhile only once the page is over
        - collects nothing where a page is opened after it looked and before it charged
- `packages/nest/tests/invoices-start-only-as-configured.test.js`
    - the payment methods invoices are collected with
        - refuse the start where the file names payment accounts and nothing collects the invoices

<!-- END proof -->

### SC-PRIC-100 — A subscriber pays what is open now

🔵 _(Superseded on 2026-12-22 by `SC-PRIC-128`.)_ 💰 A user of the tenant holding the billing
permission (`SC-UI-023`) can pay every invoice still open at once with the payment method in use,
read-only included (`SC-ADM-062`), from the account that shows what is open (`SC-PRIC-049`): a card
is charged at once, and the tenant is let go once the payment is there (`SC-PRIC-104`); a direct
debit is announced and collected the lead time after (`SC-PRIC-028`), and the tenant stays read-only
until the bank confirms it. Before paying, the user is told that a card opens the account again at
once and a direct debit only once it is collected and the bank confirms it, with the day a direct
debit announced then is collected on — the lead time this installation sets, not a fixed span;
afterwards, what was set going — paid, on its way, announced, refused, or that a payment method has
to be entered or replaced first. A card charge planned for a later day gives way to paying now; a
direct debit already announced with the payment method in use keeps the day the subscriber was told
and is not announced again; an invoice whose collection is on its way is not collected twice; and a
payment method a payment was taken back on collects nothing again (`SC-PRIC-102`).

_Source:_ #337 (decided 2026-11-09)

### SC-PRIC-128 — A subscriber pays what is open now, except what a page can still pay

🟢 💰 A user of the tenant holding the billing permission (`SC-UI-023`) can pay every invoice still
open at once with the payment method in use, read-only included (`SC-ADM-062`), from the account
that shows what is open (`SC-PRIC-049`): a card is charged at once, and the tenant is let go once
the payment is there (`SC-PRIC-104`); a direct debit is announced and collected the lead time after
(`SC-PRIC-028`), and the tenant stays read-only until the bank confirms it. Before paying, the user
is told that a card opens the account again at once and a direct debit only once it is collected and
the bank confirms it, with the day a direct debit announced then is collected on — the lead time
this installation sets, not a fixed span; afterwards, what was set going — paid, on its way,
announced, refused, or that a payment method has to be entered or replaced first. An invoice that
can still be paid on a page at the gateway (`SC-PRIC-127`) is not charged beside it, and the user is
told that a page is still open for it; one whose payment there is on its way counts as on its way. A
card charge planned for a later day gives way to paying now; a direct debit already announced with
the payment method in use keeps the day the subscriber was told and is not announced again; an
invoice whose collection is on its way is not collected twice; and a payment method a payment was
taken back on collects nothing again (`SC-PRIC-129`).

_Source:_ #337 (decided 2026-11-09) · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-subscriber-pays-what-is-open-now.test.js`
    - paying now
        - charges the card in use at once, and a tenant held back is let go
        - with the same card, once it has funds again, pays before the second attempt was due
        - answered later leaves the tenant read-only until the payment is there
        - by direct debit announces it, and collects it the lead time after
        - with a card entered since, charges a direct debit’s invoice at once, before the day it
          names
        - leaves a direct debit the invoice announced with the payment method in use to its day
        - leaves a direct debit planned with the payment method in use to the day it was announced
          for
        - leaves an invoice on its way to that collection
        - does not collect again with a payment method a payment was taken back on
        - without a payment method in use starts nothing, and says so
        - leaves an invoice not handed to the subscriber yet to the run that mails it
        - pays nothing twice for an invoice already paid
    - a payment method the subscriber enters
        - collects at once an invoice issued while none was in use
        - where its confirmation collected nothing, leaves an invoice issued while none was in use
          to the run
        - leaves an invoice that reaches the mail only after it to the run
        - before the day a direct debit’s invoice names, charges a card on that day and not earlier
    - the route a tenant pays on
        - answers that nothing can be paid where invoices are not collected
        - pays for the session’s tenant
- `packages/nest/tests/a-tenant-reads-its-invoices.test.js`
    - the day a direct debit paid now is collected on, beside the account
        - is the lead time the installation sets after its own today
        - is fourteen days after today where the installation sets no lead time
        - is answered for a tenant without a subscriber as well
- `packages/nest/tests/an-invoice-payable-on-a-page-is-not-collected-beside-it.test.js`
    - a tenant that pays now, beside a page the invoice can be paid on
        - is told that the page is still open, and nothing is collected
        - is told that a payment there is on its way
        - pays at once where the page turns out to be over
        - starts nothing where the page turns out to be paid
- `packages/nest/tests/what-follows-a-join-for-what-was-written-off.test.js`
    - an invoice a join took back whose direct debit failed before it was written off
        - is announced by the next run and collected on the day the announcement names
        - is announced at once where the tenant pays now
        - waits for the failure no run followed up yet, and is announced after the subscriber heard
          of it
        - waits for the notice of the failure that is recorded and not delivered yet
- `packages/ui-vue/tests/a-tenant-reads-its-account.test.js`
    - the day a direct debit paid now is collected on
        - is carried as the server says it
        - is none where the server does not say
    - paying what is open now
        - pays under the prefix the app gives, keeps what it set going, and reads the account again
        - that the server refuses is kept as an error, and the account is not read again
- `packages/ui-vue-tenant/tests/component/a-tenant-pays-what-is-open-now.test.ts`
    - paying now, on the account
        - is offered where something is open, with when the account opens again said beside it
        - is not offered where nothing is open, a credit included
        - pays, reads the account again, and says it is paid
        - says what follows ${what}
        - that could not be started says so

<!-- END proof -->

### SC-PRIC-101 — After a failure, nothing is tried past the due date, and read-only is told

🟢 💰 A collection that fails is told to the subscriber at their invoice email, with the invoice, the
amount, the reason and what follows. The platform tries again of its own only where that reaches
the account on or before the invoice's due date (`SC-PRIC-046`): where the reason can pass — funds
short, or a refusal that gives no cause — the same payment method once more, a card seven days
after the failure; and a payment method the subscriber entered before the failure was learned, at
once. A refused direct debit, learned days after the day it was collected, is therefore not
announced again. Otherwise nothing is collected until the subscriber starts it — paying now
(`SC-PRIC-128`) or entering a payment method (`SC-PRIC-127`) — and the notice says which helps: to
pay now where the payment method in use can still pay it, or to replace it where it cannot. Where
nothing that follows reaches the account by the due date, and unpaid invoices hold their tenant
back, the notice names the day the tenant is read-only from until the invoice is paid
(`SC-PRIC-104`): the due date, or the day the failure was learned where that is later. A gateway
tries nothing again of its own. The invoice stays as it was issued, its due date included.

_Source:_ #333 (decided 2026-10-13 and 2026-10-14) · #276 · #337 (decided 2026-11-09)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/an-attempt-is-written-in-the-invoices-turn.test.js`
    - starting an attempt
        - locks the invoice, reads its attempts, then writes the first one as submitted, without a
          conflict raised
        - writes no first attempt where one is ${status.toLowerCase()}
        - writes none where another invoice of its chain holds it back
        - answers no attempt where the insert met one, and refuses an invoice that does not exist
        - writes none for an invoice that owes nothing, reading no attempt
    - planning an attempt
        - locks the invoice, reads its attempts, then writes the next one as planned for its day
        - writes nothing where another attempt came after the one it follows
        - an announcement is written only to a planned attempt not announced yet
        - a planned attempt is taken up as sent, or withdrawn, in the invoice’s turn and only while
          it is planned
        - what follows a failure is recorded only once, and only for a failure
    - settling and taking on an attempt
        - an outcome is written only to an attempt not settled, and says whether it was
        - a hold is taken only where the last one is older than the lease
    - reading
        - the invoices due are mailed, with a payment, on or before their date, and without an
          attempt
        - the attempts not settled are the submitted ones past the lease and the pending ones past
          the hour
        - the planned attempts are listed by id
        - the failed attempts not followed up are listed by id
        - the invoices another payment method can collect are read by their last attempt and the one
          in use
        - the accounts in use are those of attempts not settled, each once
        - an attempt reads back as a record, by id and with its invoice’s others, the first first
- `packages/adapter-prisma/tests/prisma-invoice-collection.repository.test.js`
    - writing an invoice’s next attempt
        - the first is started in the invoice’s turn after its attempts were read
        - none is started where another invoice of its chain holds it back
        - no first attempt is started where the invoice has one, and nothing is written
        - a planned one is written for its day, the day as midnight UTC, on the caller’s transaction
        - no planned one is written after another attempt than the one it follows
        - an invoice that does not exist is refused
    - a write that names the state it expects
        - what
        - a planned attempt is taken up as sent, or withdrawn, in the invoice’s turn
        - a planned attempt is taken up as sent once, and read back as written
        - nothing is written for an invoice that owes nothing, started, planned or sent
    - reading
        - the invoices due and the invoices another payment method can collect are raw queries
        - the failed and the reversed attempts not followed up are listed by id
        - the planned and the unsettled attempts are listed by id, page by page
        - an attempt, an invoice’s attempts and the accounts in use read back as records
- `packages/core/tests/a-collection-notice-reads-back.test.js`
    - a failure notice
        - reads back as it was recorded, whatever follows it
        - reads back the day the tenant is read-only from
        - recorded before it named that day, reads as naming none
        - refuses ${what}
    - an announcement
        - reads back with the day it named and its mandate
        - refuses ${what}
- `packages/core/tests/a-failed-collection-is-planned-once-more.test.js`
    - a payment method that failed
        - is charged once more where funds were short or a refusal named no cause
        - is not charged again for a reason that cannot pass
        - is not charged a third time: one earlier failure with it ends its tries
        - that replaced one which failed gets its own second try
        - a withdrawn plan with it does not count as a try
        - an attempt that did not fail is not followed by another
    - the day a card is charged again
        - is ${COLLECTION_RETRY_AFTER_DAYS} days after a failure on ${failedOn}: ${expected}
    - the day a direct debit announced again is collected
        - is the lead time after its announcement where that is later than the day planned
        - is the day planned where the lead time ends before it
        - is the day planned where the lead time ends on it
        - counts the lead time across a month and a year
    - a collection the platform starts of its own
        - reaching the account on ${reaches} is ${started ? '' : 'not '}started, the due date being
          2026-02-15
    - the day a planned collection reaches the account
        - is the day planned for a card
        - is today for a card whose day planned has passed, since it is charged at once
        - is the day planned for a card planned for today
        - is the lead time after today for a direct debit announced today
        - is the day planned for a direct debit where the lead time ends before it
    - the day an invoice nothing collects by its due date makes its tenant read-only from
        - is ${from} where it is learned on ${today}, the due date being 2026-02-15
    - the day a direct debit entered or paid now is collected on
        - is the lead time the installation names after its own today
        - is fourteen days after today, in UTC, where the installation names neither
- `packages/nest/tests/a-failed-collection-is-tried-again.test.js`
    - a card that failed for a reason that can pass
        - is told to the subscriber once, at their invoice email, with the day it is charged again
        - is charged once more with the same card seven days after the failure, not the minute
          before
        - that fails again is told so, and not tried a third time: the subscriber is asked to pay it
          with the card
    - a card whose failure is learned late
        - on ${learned} is charged again ${charged ?
        - past the due date tells the day the tenant is read-only from, where tenants are held back
        - before the due date, with nothing that follows, tells the due date as the day the tenant
          is read-only from
        - tells no day where no tenant is held back
    - a collection that failed for a reason that cannot pass
        - is told, and not tried again until the payment method is replaced
    - a direct debit that failed for a reason that can pass
        - is not announced again past its due date: the subscriber is asked to pay it, read-only
          until then
    - a direct debit announced again, its invoice having reached the subscriber too late
        - is announced under its mandate for the lead time after, and debited on that day, not the
          minute before
        - whose announcement the mail refused is announced the next day, for the lead time after
          that day
        - that was announced without the announcement being recorded keeps the day it was told, and
          is not announced twice
    - a payment method that replaced the one an invoice named, or the one that failed
        - before the invoice is collected, a card in use instead of its direct debit is charged on
          the day it named
        - before the invoice is collected, a direct debit in use instead of its card is announced
          and debited the lead time after
        - after a failure that cannot pass, the replacement collects the invoice
        - a failure learned after the payment method was replaced is followed by the replacement at
          once, as the subscriber is told
        - past the due date, one entered before the refusal was learned collects nothing of its own,
          and one entered after it was told does
        - while a second charge is planned, the plan is withdrawn and the replacement charged
          instead
        - no payment method in use: the invoice waits, and the audit log says so once
        - a direct debit without a mandate reference is not announced, and waits
    - a direct debit whose invoice reached the subscriber too late for its day
        - is announced again for the lead time after, and debited then rather than on the day it
          named
    - what the subscriber is told of a failure
        - a run that stops after it planned records the notice the next time, saying what was
          planned, once
        - a plan whose card was replaced before the failure was told is not told: its replacement
          is, and charged
        - a notice that cannot be read holds up no planned collection
        - is sent by the next run where the mail refused it
        - a run that stops before it planned what follows plans it the next time, from the day it
          failed, and tells it once
        - a run that follows a failure up only past the due date charges nothing of its own, though
          the second charge counted from it fell before
    - a failure the subscriber has not heard of yet
        - holds back the direct debit the subscriber starts after it until it is told, and the audit
          log says why
        - a debit held behind each of two failures is audited for each
        - never announces a debit before a failure another run follows up while the debit is weighed
        - holds back the direct debit the subscriber starts while the run that learned the failure
          stopped before recording it
    - runs side by side
        - two runs that both see a failure tell it once and plan one second charge
        - two runs on the day a second charge is due send it once
- `packages/nest/tests/an-invoice-is-collected.test.js`
    - collecting starts
        - not without the record of what the subscriber is told, which it names
- `packages/nest/tests/invoices-start-only-as-configured.test.js`
    - the payment methods invoices are collected with
        - refuse the start where the invoices are collected and nothing records what the subscriber
          is told
- `packages/nest/tests/what-is-written-off-is-collected-no-further.test.js`
    - a former customer’s invoice the operator wrote off
        - still sends the notice of a failure recorded before the write-off, once
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - an invoice is collected through its payment gateway
        - a table without the columns of a planned attempt is brought to the shape the fragments
          declare, twice, keeping its attempts

<!-- END proof -->

### SC-PRIC-102 — A reversal is told, with read-only, and its payment method collects nothing again

🔵 _(Superseded on 2026-12-22 by `SC-PRIC-129`.)_ 💰 A reversal that opens an invoice again is told
to the subscriber at the invoice email, once: which invoice is open again and by how much, and
what follows. Nothing is collected again with the payment method the reversed payment was made
with — a direct debit collected again within the weeks a bank honours a return without question
comes back the same way, and charging a card again after a chargeback counts against the operator.
Another payment method already in use collects the invoice of its own only where that reaches the
account on or before the due date (`SC-PRIC-101`); otherwise the notice asks the subscriber to pay
now with it (`SC-PRIC-100`), or, where none can, to replace the payment method, which then
collects it (`SC-PRIC-099`). Where nothing reaches the account by the due date, and unpaid
invoices hold their tenant back, the notice names the day the tenant is read-only from until the
invoice is paid — the due date, or the day the reversal was learned where that is later
(`SC-PRIC-104`). A reversal that only shrinks a credit opens nothing and tells nobody. An invoice
left open is unpaid like any other.

_Source:_ #333 (decided 2026-10-14) · #337 (decided 2026-11-09)

### SC-PRIC-129 — A reversal is told once, and what it was paid with collects nothing again

🟢 💰 A reversal that opens an invoice again is told to the subscriber at the invoice email, once:
which invoice is open again and by how much, and what follows. Nothing is collected again with the
payment method the reversed payment was made with — a direct debit collected again within the weeks
a bank honours a return without question comes back the same way, and charging a card again after a
chargeback counts against the operator. Another payment method already in use collects the invoice
of its own only where that reaches the account on or before the due date (`SC-PRIC-101`); otherwise
the notice asks the subscriber to pay now with it (`SC-PRIC-128`), or, where none can, to replace
the payment method, which then collects it (`SC-PRIC-127`). A payment made on a page at the gateway
and taken back is told to a subscriber who has a live tenant, and to nobody where the tenant is
deleted: there is no billing area left to pay in. SaaSiCat does not know that the payment method in
use is another than the one paid with there, so it collects nothing of that invoice of its own with
a payment method entered before the payment was taken back; paying now, a payment method entered
after it — one a returning customer brought counts as entered then (`SC-PRIC-125`) — or a new
payment link does. Where nothing reaches the account by the due date, and unpaid invoices hold their
tenant back, the notice names the day the tenant is read-only from until the invoice is paid — the
due date, or the day the reversal was learned where that is later (`SC-PRIC-104`). A reversal that
only shrinks a credit opens nothing and tells nobody. An invoice left open is unpaid like any other.

_Source:_ #333 (decided 2026-10-14) · #337 (decided 2026-11-09) · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-page-payment-beside-another.integration.test.js`
    - a payment made on a page and taken back is told with the reversal, against PostgreSQL
        - a second report waits for the first, and the subscriber is told once
        - a reversal undone leaves nothing to tell, and is told where it is delivered again
        - a customer whose tenant is deleted is told nothing
- `packages/adapter-prisma/tests/integration/a-page-payment-beside-another.integration.test.js`
    - a payment made on a page and taken back is told with the reversal, against PostgreSQL
        - a second report waits for the first, and the subscriber is told once
        - a reversal undone leaves nothing to tell, and is told where it is delivered again
        - a customer whose tenant is deleted is told nothing
- `packages/core/tests/a-reversal-takes-a-payment-back.test.js`
    - a recorded collection-reversed notice
        - reads back as it was recorded
        - reads what a page was paid with as `null` where SaaSiCat does not know it, and stops where
          none is named
        - recorded before it named the day the tenant is read-only from, reads as naming none
        - with what follows unknown, or without what it owes, stops the read
- `packages/nest/tests/a-page-payment-taken-back-is-told.test.js`
    - a payment made on a page and taken back
        - is told once to the subscriber of a live tenant, however often it is reported
        - names the day it was learned as the read-only day where the due date has passed
        - is told to nobody where the tenant is deleted
        - says what it was made with (${type ?? 'unknown to SaaSiCat'}), not the payment method in
          use
        - asks for a payment method where none is in use
        - asks for another payment method where the one in use was refused for good
        - names what is owed again where only a part was taken back, and the rest later tells
          nothing more
        - names only what is still pursued, and is told to nobody where that is nothing
        - that a credit covers is told to nobody, until what covered it is taken back
        - that covered another page’s payment tells the two once
        - is told about the invoice that stands, where the one the page was for is cancelled since
        - is told where the mail fails at first, by the run after it
        - is said in the log where nothing is wired that tells, and is recorded all the same
    - what else stood for an invoice whose payment on a page is taken back
        - a collection planned before is withdrawn, not sent${deleted ? ', the tenant deleted' : ''}
        - a failure not followed up yet is told by the reversal, and plans nothing
        - an attempt that succeeded beside it is followed up with it, so nobody is told a second
          time
        - a direct debit the subscriber starts is announced only once the reversal is told
        - a direct debit the subscriber started since stays planned where more is taken back
        - a reversal of another invoice holds no direct debit back
- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - after a reversal opened an invoice again
        - the subscriber is told once, asked to replace the payment method, and nothing is collected
          from it again
        - with another payment method in use, before the due date, the subscriber is told so and the
          invoice is collected with it
        - with another payment method in use, followed up in the last run of the due date, is
          collected in that run as its notice says
        - with another payment method in use, past the due date, nothing is collected of its own:
          the subscriber is asked to pay it, read-only until then
        - a direct debit the subscriber starts with another payment method waits until they heard of
          the reversal
        - a reversal given back before the run follows it up tells nobody
    - a payment that arrived late beside another attempt, reversed
        - is told once, and the invoice is collected with no payment method it was reversed on
        - waits while the attempt beside it is on its way, and tells nobody once that one paid
        - while the attempt beside it never left, that one is not sent with the reversed card, and
          one notice tells the subscriber
- `packages/nest/tests/an-invoice-is-cancelled.test.js`
    - the collections of a cancelled invoice’s chain
        - a failure of the cancelled invoice’s attempt is recorded and told to nobody, and the
          replacement is collected once it is resolved
        - a failure told to nobody, its replacement paid late by then, holds no direct debit back
          once that payment is reversed
        - a reversal is told only once no attempt of any invoice of the chain is on its way, about
          the invoice that stands
        - a reversal of a payment that moved tells the subscriber the replacement is open again
        - a replacement a reversal opens past its due date is not collected with a payment method
          entered before: the subscriber is asked to pay it
        - a reversal is followed up in its chain’s turn: read, told and marked on the transaction
          that holds the chain
- `packages/nest/tests/an-invoice-payable-on-a-page-is-not-collected-beside-it.test.js`
    - an invoice whose payment on a page was taken back
        - is not collected with a payment method that was in use before
        - is collected with one the subscriber enters afterwards
        - is paid by the subscriber now with the one in use

<!-- END proof -->

### SC-PRIC-144 — A failed or reversed payment nobody is left to tell of is recorded as told to nobody

🟢 💰 A subscriber without a live tenant keeps no address once no claim is left (`SC-PRIV-032`). A
payment the bank takes back after that still opens its invoice and is still recorded, but there is
nobody to tell and no tenant left to enter an address. So the notice — of a reversal
(`SC-PRIC-129`), of a failed collection (`SC-PRIC-101`) — is recorded once as told to nobody, said
once in the log with the number of its invoice and why, and not tried again. The invoice is the
operator's to follow up, and telling the subscriber with it: an address the operator enters later
does not send the notice after all. The run does not count it among those told.

Where an address is left it is used: the one a cancellation was given for its replacement, or the
subscriber's own. A subscriber with a tenant and no address can still enter one, so its notice waits
and goes out once it has. Whose notice it is follows the invoice: a subscriber joined into another
before it was told (`SC-ADM-027`) leaves its notice to the one that holds the invoice now, with that
one's tenant and address. And an announcement of a direct debit is never recorded as told where
nobody was told: without it nothing is collected (`SC-PRIC-028`), whoever the subscriber is.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - a notice of a subscriber without an invoice email
        - ${what}, with no tenant left: recorded once as told to nobody, and neither sent, counted
          nor tried again
        - ${what}, with a tenant that can still enter an address: waits for it, and is then told
        - ${what}, not told before the subscriber was joined into another: goes to the address of
          the one it was joined into
        - ${what}, of a subscriber joined into one without an address: waits for it, and is then
          told
        - about a replacement goes to the address its cancellation was given, with no tenant and no
          address of the subscriber left
        - announcing a direct debit, with no tenant left: never counts as announced, and nothing is
          collected

<!-- END proof -->

### SC-PRIC-103 — Before replacing the payment method, the subscriber learns when a new one collects

🟢 💰 Where a user of the tenant holding the billing permission (`SC-UI-023`) replaces the payment
method, they are told beforehand that a new card is charged at once for what is due, and that a new
direct debit is collected no earlier than the day the lead time this installation sets puts after
today (`SC-PRIC-028`) — that day named — so that whoever has to pay before an invoice's due date
can choose the card (`SC-PRIC-104`, `SC-PRIC-127`). A direct debit entered after an invoice was
issued is collected then even where that falls after its due date, and the tenant is read-only from
the due date until it is paid; the notice before replacing is what says so in advance.

_Source:_ #337 (decided 2026-11-09)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-failed-collection-is-planned-once-more.test.js`
    - the day a direct debit entered or paid now is collected on
        - is the lead time the installation names after its own today
        - is fourteen days after today, in UTC, where the installation names neither
- `packages/nest/tests/a-tenant-changes-its-payment-method-through-the-gateway.test.js`
    - the tenant sees the payment method in use
        - beside it, the day a direct debit entered now is collected on: the lead time after the
          installation’s today
- `packages/ui-vue/tests/a-payment-method-is-shown-to-whoever-may-see-it.test.js`
    - the day a direct debit entered now is collected on
        - is carried as the server says it
        - is none again once a later read fails
        - is none where the server does not say
- `packages/ui-vue-tenant/tests/component/a-payment-method-is-changed-in-the-providers-form.test.ts`
    - before it is replaced
        - says a new card is charged at once and a new direct debit no earlier than the day the
          server names, as the application writes days
        - writes the day as it came where the application gives no date formatter
        - says nothing of it where the server names no day

<!-- END proof -->

### SC-PRIC-035 — An invoice left unpaid past its grace period makes the tenant read-only

🔵 _(Superseded on 2026-10-14 by `SC-PRIC-081`.)_ 💰 A collection that fails, the first one after
sign-up included, and a reversal (`SC-PRIC-031`) leave the invoice open; the gateway retries, and
the subscriber is told. An invoice still open when the grace period named in `config/saas.yaml` has
passed, counted from its due date (`SC-PRIC-046`), puts the tenant into read-only (`SC-ADM-024`),
where a user holding the billing permission (`SC-UI-023`) can still replace the payment method.
Settling every overdue invoice lifts that reason and no other: a tenant whose subscription has ended
(`SC-CANC-020`), that the operator suspended or that is being deleted (`SC-PRIV-022`) stays as
restricted as that reason makes it. Suspending the tenant stays the operator's decision
(`SC-ADM-005`). Sign-up activates on a confirmed payment method rather than a completed collection
(`SC-REG-022`), and this is what keeps that from being service against an invoice nobody pays.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-081 — An invoice left unpaid past its grace period makes the tenant read-only

🔵 _(Superseded on 2026-11-09 by `SC-PRIC-098`.)_ 💰 A collection that fails, the first one after
sign-up included,
and a reversal (`SC-PRIC-084`) leave the invoice open; it is collected again and the subscriber told
as `SC-PRIC-080` says. An invoice still open when the grace period named in `config/saas.yaml` has
passed, counted from its due date (`SC-PRIC-046`), puts the tenant into read-only (`SC-ADM-024`),
where a user holding the billing permission (`SC-UI-023`) can still replace the payment method.
Settling every overdue invoice lifts that reason and no other: a tenant whose subscription has ended
(`SC-CANC-020`), that the operator suspended or that is being deleted (`SC-PRIV-022`) stays as
restricted as that reason makes it. Suspending the tenant stays the operator's decision
(`SC-ADM-005`). Sign-up activates on a confirmed payment method rather than a completed collection
(`SC-REG-022`), and this is what keeps that from being service against an invoice nobody pays.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #333
(decided 2026-10-14)

### SC-PRIC-098 — An invoice unpaid on its due date makes the tenant read-only until it is paid

🔵 _(Superseded on 2026-11-16 by `SC-PRIC-104`.)_ 💰 An invoice still open on its due date
(`SC-PRIC-046`) makes the tenant its subscriber is live for read-only (`SC-ADM-055`) from that day,
within the quarter of an hour the run takes, until it is paid; there is no grace period, and before
its due date an invoice holds nobody back, unless an invoice it replaced had come due, was refused
and still owed when it was replaced: a correction is not a payment, and the tenant stays read-only
until the replacement is paid, whatever day the replacement states. A refusal a later payment made
good before the correction counts no more, and a payment taken back after it counts against the
replacement. The one thing that keeps an unpaid invoice from holding back is a collection sent by
its due date and still on its way, with nothing failed before it, of the invoice or of one it
replaced: a direct debit sent on the due date holds nobody back while the bank has not answered, and
its refusal days later holds the tenant back once it is there. A card declined, a direct debit
refused or returned, a chargeback (`SC-PRIC-084`), a collection planned for a later day and no
payment method at all leave the tenant read-only, and so does a collection started again after a
refusal while it waits for the bank: the tenant is let go when the payment is there, not before. A
user holding the billing permission (`SC-UI-023`) can still replace the payment method, and the
replacement collects the invoice. The payment that settles an invoice lifts that reason at once and
no other: a tenant whose subscription has ended (`SC-CANC-027`), that the operator suspended or that
is being deleted (`SC-PRIV-022`) stays as restricted as that reason makes it, and with two invoices
unpaid the tenant stays read-only until both are paid. Suspending the tenant stays the operator's
decision (`SC-ADM-005`). Sign-up activates on a confirmed payment method rather than a completed
collection (`SC-REG-022`), and this is what keeps that from being service against an invoice nobody
pays.

_Source:_ #276 · #337 (decided 2026-11-09) · #498

### SC-PRIC-104 — An invoice unpaid on its due date makes the tenant read-only until it is paid

🟢 💰 An invoice still open on its due date (`SC-PRIC-046`) makes the tenant its subscriber is live
for read-only (`SC-ADM-062`) from that day, within the quarter of an hour the run takes, until it is
paid; there is no grace period, and before its due date an invoice holds nobody back, unless an
invoice it replaced had come due, was refused and still owed when it was replaced: a correction is
not a payment, and the tenant stays read-only until the replacement is paid, whatever day the
replacement states. A refusal a later payment made good before the correction counts no more, and a
payment taken back after it counts against the replacement. The one thing that keeps an unpaid
invoice from holding back is a collection sent by its due date and still on its way, with nothing
failed before it, of the invoice or of one it replaced: a direct debit sent on the due date holds
nobody back while the bank has not answered, and its refusal days later holds the tenant back once
it is there. A card declined, a direct debit refused or returned, a chargeback (`SC-PRIC-084`), a
collection planned for a later day and no payment method at all leave the tenant read-only, and so
does a collection started again after a refusal while it waits for the bank: the tenant is let go
when the payment is there, not before. A user holding the billing permission (`SC-UI-023`) can still
replace the payment method, and the replacement collects the invoice. The payment that settles an
invoice lifts that reason at once and no other, unless the tenant's deletion has begun, whose close
lifts it (`SC-PRIV-025`): a tenant whose subscription has ended (`SC-CANC-027`), that the operator
suspended or that is being deleted (`SC-PRIV-022`) stays as restricted as that reason makes it, and
with two invoices unpaid the tenant stays read-only until both are paid. Suspending the tenant stays
the operator's decision (`SC-ADM-005`). Sign-up activates on a confirmed payment method rather than
a completed collection (`SC-REG-022`), and this is what keeps that from being service against an
invoice nobody pays.

_Source:_ #276 · #337 (decided 2026-11-09) · #498 · #338 (decided 2026-11-16)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/integration/rls-bypass.integration.test.js`
    - under a forced tenant policy the overdue run holds a tenant back, and its payment lets it go
        - the run records a reason on each tenant whose invoice is overdue
        - the payment that settles an invoice lifts its reason at once, and only that one
        - the next run lifts the reason of an invoice paid since
- `packages/core/tests/an-invoice-unpaid-on-its-due-date-holds-its-tenant-back.test.js`
    - an open invoice holds its tenant back
        - ${holds ? 'holds' : 'does not hold'} it ${why}
    - the reasons a run records and lifts
        - an invoice that holds its tenant back without a reason gets one, on the tenant it names
        - an invoice that holds its tenant back already is left as it is
        - a reason whose invoice holds nobody back any more is lifted, and only that one
        - an invoice whose subscriber is live for another tenant now moves its reason there
        - a reason of another kind is not this rule’s to lift, whatever it refers to
        - a reason of another kind about the same invoice does not stand in for one
        - a reason lifted before is no reason: the invoice gets a new one, and nothing is lifted
          twice
        - an invoice listed twice is one reason
        - two invoices of one tenant are two reasons, so settling one leaves the other holding
        - a tenant whose deletion has begun gets no reason and loses none; another tenant does
        - a deletion reason lifted holds the rule back no more
    - what a replaced invoice still owed when it was replaced
        - is its total where nothing settled it
        - is nothing where a payment settled it before, a refusal before that made good
        - is what a reversal before the cancellation took back again
        - leaves out the shares the cancellation moved, and what came after it
        - counts in cents, not in binary fractions
    - the reversals that still take a payment back
        - are none, with nothing reversed
        - are the reversal that took it back
        - are none once the gateway gave that reversal back in full, on whichever invoice
        - are the reversal given back in part
        - are the one of two reversals not given back
        - count in cents, not in binary fractions
    - a chain of corrections holds its tenant back
        - a payment taken back on B holds C’s tenant before C’s own due date
        - given back on C, where the gateway writes it, it holds C’s tenant back no more
        - a refusal A made good before its correction counts no more on B
        - a refusal A had come due with and still owed holds B’s tenant before B’s due date
        - an empty chain holds nobody back
- `packages/nest/tests/an-invoice-unpaid-on-its-due-date-holds-its-tenant-back.test.js`
    - an invoice left unpaid
        - is open and due on 15 February, its card refused on the day it was issued
        - holds nobody back before its due date, a refused card included
        - makes the tenant read-only on its due date, recorded by the run
        - is one reason however often the run finds it
        - with no payment method to collect it, holds the tenant back from its due date
        - holds back only the tenant whose subscriber owes it
        - holds nobody back where its subscriber is live for no tenant any more
    - a direct debit collected on its due date
        - holds nobody back while it waits for the bank
        - that the bank refuses days later holds the tenant back once the refusal is there
    - settling an overdue invoice
        - by the payment that collects it lifts the reason at once, before any run
        - started again by the tenant, lifts nothing while the payment waits, and lifts it once it
          is there
        - in part lifts nothing: what is still owed holds the tenant back
        - lifts that reason and no other: a tenant the operator suspended stays suspended
        - reads the reasons of its own tenant alone, however many others are held back
        - in another way than a collection is found by the next run, which lets the tenant go
        - by cancelling it so that nothing is owed, lets the tenant go at the next run
        - a subscriber live for no tenant any more lets its former tenant go at the next run
    - a payment started after the due date
        - with nothing failed before, lets the tenant go once it is there, not while it waits
    - an invoice that replaced a cancelled one
        - carries the refusal of the invoice it replaced, while its own collection waits
        - cancelled once it was due and refused, keeps the tenant held until the replacement is paid
    - a refusal a payment made good
        - counts no more once the invoice is replaced; a payment taken back after holds from the
          replacement’s due date
    - a chain of corrections
        - forgets a refusal behind an invoice that was paid before it was replaced
    - a payment taken back on a corrected invoice
        - keeps the tenant held through the next correction, until the money comes back
    - a payment taken back
        - opens the invoice again, and the next run holds the tenant back until it is paid again
    - the quarter-hourly run
        - holds a tenant back once its invoice is unpaid on its due date
        - collects first, so an invoice it collects holds nobody back, not even for a moment
        - with an invoice due the day it is issued, a refused card holds the tenant back in the run
          that issues it
    - a payment that lands while the run compares
        - before its reason is recorded leaves no reason standing
        - after the reason it lifts was read as gone leaves none recorded again
    - a tenant whose deletion has begun
        - gets no reason from an invoice unpaid on its due date; another tenant does
        - keeps the reason it had when its invoice is paid: the run lifts none, the close does
        - keeps the reason it had when the payment that settles its invoice comes in

<!-- END proof -->

### SC-PRIC-105 — No plan period is charged while the contract names a version not bound

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-145`.)_ 💰 Where the contract in force names a plan version
other than the one the subscription is bound to — a plan change written without its contract: an
onboarding whose contract the store failed to write after it, or a change that could not be put back
(`SC-CHG-025`, `SC-CHG-026`) — no plan period is charged until a contract names the version bound,
so the tenant is not charged the plan they left. The journal writes that contract itself the next
time it brings the account up to date — taking effect when the window the change opened began, where
that came after the contract in force, and at that moment otherwise — and where it is refused, the
next call tries again. A plan line naming no version, or a subscription bound to none, gives nothing
to compare and holds nothing back, and a trial, which is charged nothing, gets no contract written.

_Source:_ #338

### SC-PRIC-036 — What an invoice owes and how it is paid changes one step at a time

🟢 💰 Cancelling an invoice (`SC-PRIC-143`), recording a payment event (`SC-PRIC-029`) or a reversal
(`SC-PRIC-084`) against it, and marking a collection for it as submitted to the gateway
(`SC-PRIC-034`) take turns, and the turn belongs to the invoice's chain: the invoice and every
replacement that follows it, however many cancellations deep, share one. Each reads the chain's
state only once it holds the turn, so a payment event for a cancelled invoice and the cancellation
of its replacement never read the same replacement at once, and the event settles the invoice that
stands in the chain when it holds the turn. A collection that finds the invoice cancelled is not
submitted, and a request only leaves once its attempt is marked, so no request is sent for an
invoice a cancellation has already replaced. A second cancellation that finds the invoice already
cancelled is refused; a mistake on the replacement is corrected by cancelling the replacement. No
invoice of a chain is collected while an attempt submitted for any invoice of that chain is
unresolved, so a replacement of a replacement waits for the attempt its first predecessor sent. The
turn covers the writes and not the gateway's answer, which arrives as an event of its own.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/an-attempt-is-written-in-the-invoices-turn.test.js`
    - starting an attempt
        - locks the invoice, reads its attempts, then writes the first one as submitted, without a
          conflict raised
        - writes no first attempt where one is ${status.toLowerCase()}
        - writes none where another invoice of its chain holds it back
        - answers no attempt where the insert met one, and refuses an invoice that does not exist
        - writes none for an invoice that owes nothing, reading no attempt
    - planning an attempt
        - locks the invoice, reads its attempts, then writes the next one as planned for its day
        - writes nothing where another attempt came after the one it follows
        - an announcement is written only to a planned attempt not announced yet
        - a planned attempt is taken up as sent, or withdrawn, in the invoice’s turn and only while
          it is planned
        - what follows a failure is recorded only once, and only for a failure
    - settling and taking on an attempt
        - an outcome is written only to an attempt not settled, and says whether it was
        - a hold is taken only where the last one is older than the lease
    - reading
        - the invoices due are mailed, with a payment, on or before their date, and without an
          attempt
        - the attempts not settled are the submitted ones past the lease and the pending ones past
          the hour
        - the planned attempts are listed by id
        - the failed attempts not followed up are listed by id
        - the invoices another payment method can collect are read by their last attempt and the one
          in use
        - the accounts in use are those of attempts not settled, each once
        - an attempt reads back as a record, by id and with its invoice’s others, the first first
- `packages/core/tests/an-invoice-is-corrected-by-a-cancellation.test.js`
    - the invoice that stands in a chain
        - is the first invoice where nothing was cancelled
        - is the last replacement, however many cancellations deep
        - is none where the last cancellation left no replacement
- `packages/nest/tests/an-invoice-is-cancelled.test.js`
    - a cancellation refused
        - for an invoice that does not exist
        - for an invoice cancelled already, and for a cancellation invoice, drawing no number
        - while the invoice’s document is not archived
        - where the subscriber can be reached at no address, until one is given
        - for an invoice that states a credit
        - where the direct debit in use names no mandate the replacement could announce
        - at every start without the transaction it is written on
    - the collections of a cancelled invoice’s chain
        - a failure of the cancelled invoice’s attempt is recorded and told to nobody, and the
          replacement is collected once it is resolved
        - a failure told to nobody, its replacement paid late by then, holds no direct debit back
          once that payment is reversed
        - a reversal is told only once no attempt of any invoice of the chain is on its way, about
          the invoice that stands
        - a reversal of a payment that moved tells the subscriber the replacement is open again
        - a replacement a reversal opens past its due date is not collected with a payment method
          entered before: the subscriber is asked to pay it
        - a reversal is followed up in its chain’s turn: read, told and marked on the transaction
          that holds the chain
- `packages/nest/tests/an-invoice-written-off-is-not-cancelled.test.js`
    - a cancellation whose invoice a join moved before its turn
        - takes the turn of the subscriber it was moved to, once, and cancels it there
        - previews it in the turn of the subscriber it was moved to
        - moved again before the second turn, is refused, and nothing is written
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - an invoice is corrected by a cancellation invoice
        - a database from before ends up with the schema the fragments declare, twice
        - an invoice issued before begins a chain of its own, paid on issue by nothing
        - a reversal given back before records what of that covered its cases, once
        - a correction's line names a line of its invoice, and no other line names one
        - a correction's line already there without the line it corrects stops it, and says so
        - the files that created the invoices and the payments, run again, leave the chain in place
        - an installation whose invoices are not collected gains the chain, and runs through
        - an installation without invoices is left without them, and runs through

<!-- END proof -->

### SC-PRIC-037 — The tax a subscriber is charged is decided by a tax adapter for the issuer

🟡 _(Decided, not yet delivered.)_ 💰 SaaSiCat itself interprets no tax law, since an installation may
run in any country. `config/saas.yaml` names the installation's tax adapter, a package for the
country of the issuer. For each charge the adapter decides the treatment, such as the standard or a
reduced rate, an exemption, the reverse charge, not taxable in the issuer's country, or a small
business's exemption, together with the rate and the note the invoice has to carry. It decides from
the issuer, the period the charge covers and the subscriber's origin as its record stands when the
invoice is issued: the country of the billing address, whether the subscriber is a business, and its
validated tax identifier (`SC-PRIC-040`). A price shown before a subscriber's origin is known, such
as on the pricing page, states the treatment for a subscriber in the issuer's country and says so.
For an installation that names an adapter, `SC-PRIC-065`, `SC-PRIC-066`, `SC-PRIC-067`,
`SC-MKT-027` and `SC-CFG-037` take the rate from it.

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

### SC-PRIC-038 — A contract and an invoice record the tax treatment and the adapter that decided it

🟡 _(Decided, not yet delivered.)_ 💰 The treatment, the rate, the note and the adapter's name and
version are written with the contract when it is concluded and with each invoice when it is issued,
so a document still says why it carries the tax it does after the adapter is updated or replaced. An
update never changes a document already issued (`SC-PRIC-143`).

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-invoice-is-issued.test.js`
    - the tax of an invoice
        - is the adapter’s, computed once per rate, with the treatment and the adapter recorded
        - is decided for the issuer the invoice names, where that is the contract’s and not the
          file’s
        - is decided anew for the subscriber as it stands when the invoice is issued

<!-- END proof -->

### SC-PRIC-039 — A subscriber the tax adapter cannot treat is refused before a contract exists

🟡 _(Decided, not yet delivered.)_ 💰 Sign-up and an operator creating a subscriber ask the adapter
first. A case it answers as not supported is refused with a sentence saying so rather than invoiced
with a guessed tax. A subscriber whose origin changes into such a case (`SC-PRIC-043`) is shown to
the operator, and its next invoice is not issued until the operator resolves it.

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

### SC-PRIC-040 — A tax identifier is validated before a tax treatment depends on it

🟡 _(Decided, not yet delivered.)_ 💰 The adapter names how, such as the European Union's VIES service
for a VAT identification number, and the result is kept with its date and the confirmation the
service returned. A check that cannot be completed, such as while the service is unavailable, leaves
the identifier unvalidated, and the adapter decides as though there were none; it never decides in
the subscriber's favour on an identifier it could not check.

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-tax-origin-reads-what-was-checked.test.js`
    - a VAT id counts as validated only on a counting check that found that number valid
        - a valid check of the number the subscriber has validates it
        - a check that found it invalid does not
        - nor does a valid check of another number
        - nor no check at all, and a subscriber without a number has none to validate
    - a check counts only for the number held, completed while held, never over a later one
        - over no check, an older check, or one of a number corrected away
        - not over a check that completed later, so an older valid never replaces a newer invalid
        - of two with the same date, the one written last
        - not for a number the subscriber does not hold
        - not when it completed before the number was last set, and from that moment on
- `packages/tax-de/tests/a-vat-id-is-checked-through-vies.test.js`
    - an answer about the number is a completed check, kept as the service sent it
        - found valid, with the request identifier that confirms it
        - dated when the whole answer has arrived, not when its headers did
        - found invalid
        - a number VIES cannot read as one is found invalid
    - no answer about the number is a check that did not complete, never a valid one
        - a failure VIES reports, such as a member state that cannot answer
        - a failure without an error code
        - an HTTP error
        - a body that is not JSON, or JSON that says nothing about validity
        - no answer within the time allowed
        - headers within the time allowed, but no body
        - a service that cannot be reached

<!-- END proof -->

### SC-PRIC-041 — An invoice computes its tax once per rate, by the rule its tax adapter names

🟢 💰 The German adapter names the rule of EN 16931: the tax of each
rate is that rate applied to the net total of its lines, rounded once, and the invoice total is the
net total plus that tax. The amount the invoice states, the amount collected and the amount a
payment settles are that one figure. The total is never the sum of the lines' own rounded taxes,
which can differ from it by cents: ten lines of 12.34 net at 19 % carry 2.34 each, 23.40 together,
while the rate applied to 123.40 gives 23.45.

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-is-drawn-up-from-its-charges.test.js`
    - the tax an invoice states
        - is the rate applied once to the net of its lines, not the sum of each line’s rounded tax
        - is the adapter’s, whatever rule it names
        - carries the treatment the adapter decided, and its rate on every line
        - is computed per rate, the lowest rate first, and a discount lowers its rate’s net
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - the tax of an invoice
        - is the adapter’s, computed once per rate, with the treatment and the adapter recorded
        - is decided for the issuer the invoice names, where that is the contract’s and not the
          file’s
        - is decided anew for the subscriber as it stands when the invoice is issued
- `packages/tax-de/tests/an-invoice-carries-what-german-law-requires.test.js`
    - what an invoice of an issuer in Germany has to carry
        - a complete invoice lacks nothing
        - the ${side}'s ${field}, missing or blank, is named
        - the ${side}'s second address line may be missing
        - the issuer's tax number or its VAT number — either is enough, neither is a gap
        - the reverse charge names both parties' VAT numbers, and its note
        - a standard invoice asks for no VAT number of the subscriber
        - a ${kind} invoice says why it carries no German VAT
        - an invoice without lines, or with a line nobody named, is not complete
        - every gap is named, in the order an invoice reads
    - an invoice's tax, once per rate
        - is the rate applied to the net total, not the sum of the lines’ rounded taxes
        - keeps each rate apart, the lowest first, and a discount lowers its rate’s net

<!-- END proof -->

### SC-PRIC-042 — An invoice is issued in the format its tax adapter requires

🟡 _(Decided, not yet delivered.)_ 💰 The German adapter requires ZUGFeRD in the EN 16931 profile, one
file a person reads as a PDF and a program reads as structured data, for cancellation and
replacement invoices as well. That file is what is archived, sent (`SC-PRIC-094`) and downloaded
(`SC-AUD-014`). Rendering stays a port, so an application's own renderer can produce it. A rendered
file the adapter's format check refuses is not issued. The content check and the format check come
from one profile of the adapter, so content that passed before the number was drawn (`SC-PRIC-027`)
renders into a file that passes; a refusal after all is a defect of the renderer or the adapter, so
the invoice keeps its number, waits for its document as `SC-PRIC-033` has it until the defect is
fixed, and the operator is shown the refusal.

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/invoice-zugferd/tests/renders-an-invoice-the-german-adapter-accepts.test.js`
    - an issued invoice rendered by the default renderer
        - (${name}) is the file the German adapter asks for, named by its number
        - is the same bytes every time, whatever was rendered in between
        - is dated from the moment the invoice was issued, not the clock
        - of another invoice is another file, under another identifier
    - an issued invoice and its twin issued in a test operation
        - (${name}) are each refused by the German adapter as the file of the other
    - what the page says
        - the parties, the invoice’s facts, its lines and its total, labelled in German and English
        - the subscriber’s VAT id and its country by name, under the reverse charge
        - a direct debit announced with its amount, the day it is collected from and its mandate, in
          German and English
        - a card named by the last four digits of its number, and nothing more
        - the treatment’s note before how the invoice is paid, each a paragraph of its own
        - no document for a direct debit without ${what}, which its announcement names
        - nothing about a payment where the invoice is not collected
        - the footer lines and the page’s number on every page of an invoice that runs on
        - a footer line wider than the page, broken onto the next line, on every page
        - a name or an address line wider than its column, all of it, line after line
        - no footer where the invoice carries none
        - Greek and Cyrillic in their letters, a character its font has no glyph for as ?, and the
          XML as written but for what XML cannot hold
    - where the page sets its text
        - (${name}) keeps every run of text between the margins, clear of every other
        - (${name}) leaves 5 mm at least between the foot and the text above it
        - (${name}) keeps the title and the facts to their place under the prefix ${prefix}, and all
          of them
        - goes on in the next line with a following page’s heading that an application’s wider
          typeface takes past the margin
    - a figure
        - of ${amount} reads ${page} on the page and ${xml} in the XML
        - taken off at the smallest amount reads -0,01, as one unit taken back at 0.01
    - the XML it carries
        - takes a line off as one unit taken back at a price that is not negative
        - names the categories and reasons EN 16931 asks for each treatment
        - outside the scope of VAT, names no VAT id and no rate, and identifies the seller otherwise
        - of a small business with a tax number only, identifies the seller by it
        - under the reverse charge, names both VAT ids
    - a cancellation invoice
        - is titled Stornorechnung on its page and in its metadata, and no document is a Gutschrift
        - names the invoice it cancels and why, beside its facts and under its title
        - states the cancelled amounts reversed, each line naming the line it cancels, and asks for
          nothing
        - names no way of paying, whatever payment method its record still carries
        - under the reverse charge states its tax as nothing, not as minus nothing
        - carries a credit note stating the cancelled invoice’s amounts, naming it and why
    - a replacement
        - is an invoice naming the invoice it replaces and why, and each line the line it replaces
        - paid already, states what was paid and that nothing is due, and names no way of paying
        - paid in part, announces the debit of what is left alone
    - a replacement that lowers a line
        - names, beside the counter-entry, the line it corrects, in the file and on the page
    - an invoice that corrects none
        - names no invoice it corrects and no reason
    - a font the application passes
        - is the one the page is set in
- `packages/nest/tests/an-invoice-document-is-archived-and-mailed.test.js`
    - an issued invoice’s document
        - is rendered from the invoice as issued, checked, its checksum recorded, and archived
        - is archived once: the next run renders nothing again
        - that the adapter refuses waits under its number, recorded nowhere, until the defect is
          fixed
        - whose hold could not be written to the audit log is written there by the next run
        - rendered in another shape before anything was archived takes the place of the recorded
          one, both named in the audit log
        - rendered again is not put in place of the recorded one where the audit log cannot say so
        - the archive already keeps is the one it was issued as: the record follows it, and nothing
          is rendered
        - the archive keeps in another shape than the one recorded is the one the record follows,
          both named in the audit log
        - the archive keeps and the adapter refuses is held, and the archived one stays
        - the archive keeps that no longer matches its own checksum is held for the operator
- `packages/tax-de/tests/an-invoice-document-is-the-file-german-law-asks-for.test.js`
    - a rendered invoice
        - that is ZUGFeRD EN 16931 and says what the invoice records passes
        - that is not a PDF at all is refused as such, and nothing further is read
    - the container
        - ${what} is refused
    - a container written with the wrong types
        - ${what} is refused for it
    - the embedded XML
        - ${what} is refused
        - naming a party whose recorded name holds a character XML cannot hold passes with ? in its
          place, and not otherwise
        - naming a party whose recorded name holds a carriage return passes as the line feed every
          parser reads
        - stating what the format gives once twice, once as the invoice records it, is refused
        - stating 58.30 where the invoice is 58.31 is refused, wherever in the totals it says so
        - stating a total as nothing, or as no number, is refused
        - stating a day in another format than 102 is refused
        - that holds nothing but its root names everything the invoice records as missing
        - filed in a kid of the name tree, its name a literal string, is found and passes
        - the buyer's VAT id › the invoice records one: stated as recorded, or left out, passes
        - the buyer's VAT id › under the reverse charge, stated as recorded passes
        - the buyer's VAT id › under the reverse charge, left out, another one, or a second one is
          refused
        - outside the scope of VAT › names no VAT id and states no rate, as EN 16931 asks, and
          passes
        - outside the scope of VAT › naming the seller’s VAT id is refused (BR-O-02)
        - outside the scope of VAT › naming the buyer’s VAT id is refused (BR-O-02)
        - outside the scope of VAT › stating a rate is refused (BR-O-05)
        - outside the scope of VAT › stating a rate on a line is refused (BR-O-05)
        - outside the scope of VAT › a line without any VAT breakdown is refused (BR-CO-04)
        - outside the scope of VAT › categorised S rather than O is refused, in the breakdown and on
          the lines
        - outside the scope of VAT › stating a rate on a line in a second VAT breakdown is refused
          (BR-O-05)
        - of an issuer without a tax number may leave the registration out
        - of an issuer with a tax number must carry it
    - a cancellation invoice
        - stating the cancelled figures as a credit note, naming the invoice it cancels, passes
        - ${what} is refused
    - a replacement
        - naming the invoice it replaces passes
        - naming none is refused, and so is one stated as a credit note
        - that took over what was paid for the invoice it replaces › stating it as paid, and the
          amount due less it, passes
        - that took over what was paid for the invoice it replaces › stating ${what} is refused
    - an invoice that corrects none
        - naming an invoice it corrects is refused

<!-- END proof -->

### SC-PRIC-078 — The shipped renderer issues an invoice the format's own validators accept

🟢 💰 SaaSiCat ships a renderer for ZUGFeRD in the EN 16931 profile,
so an installation invoices without writing one: a PDF/A-3 with embedded fonts that a person reads,
labelled in German with English beside it, carrying the CII XML a program reads (`SC-PRIC-042`). Its
fonts set Latin, Greek and Cyrillic script; a character they have no glyph for is shown on the page
as `?` and kept in the XML as written, unless XML cannot hold it at all, as a control character,
which is `?` there too, and a carriage return is written as the line feed every XML parser reads
it as. An application whose subscribers write in another script
passes a font of its own, or uses a renderer of its own instead. The shipped renderer's
output is checked in CI by validators independent of SaaSiCat — PDF/A by veraPDF, the XML against
the EN 16931 and Factur-X schematron — for each treatment the German adapter decides, so a change
that breaks the standard fails the build rather than reaching a subscriber's bookkeeping.

_Source:_ #332 · #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-e-invoice-says-only-what-its-xml-can-hold.test.js`
    - the VAT category of a treatment
        - is the one EN 16931 names, for every treatment an adapter can decide
    - a character in an e-invoice
        - stands as it is: ${what}
        - cannot stand, and is written as ?: ${what}
        - a carriage return, alone or before a line feed, is the line feed any XML parser reads
        - is judged the same however often it is asked, each one replaced
- `packages/invoice-zugferd/tests/every-glyph-on-the-page-is-drawn.test.js`
    - a rendered page
        - (${name}) draws every character it shows
        - set in a font of the application whose glyph data has odd lengths, draws every character
          it shows
    - a font whose glyph data has odd lengths, padded
        - has every glyph at an even offset, its outline and its advance as they were
        - keeps the checksum a font carries over its whole file
        - leaves the bytes it was handed as they were
        - padded again is the same font
        - without TrueType outlines is left as it came
- `packages/invoice-zugferd/tests/renders-an-invoice-the-german-adapter-accepts.test.js`
    - an issued invoice rendered by the default renderer
        - (${name}) is the file the German adapter asks for, named by its number
        - is the same bytes every time, whatever was rendered in between
        - is dated from the moment the invoice was issued, not the clock
        - of another invoice is another file, under another identifier
    - an issued invoice and its twin issued in a test operation
        - (${name}) are each refused by the German adapter as the file of the other
    - what the page says
        - the parties, the invoice’s facts, its lines and its total, labelled in German and English
        - the subscriber’s VAT id and its country by name, under the reverse charge
        - a direct debit announced with its amount, the day it is collected from and its mandate, in
          German and English
        - a card named by the last four digits of its number, and nothing more
        - the treatment’s note before how the invoice is paid, each a paragraph of its own
        - no document for a direct debit without ${what}, which its announcement names
        - nothing about a payment where the invoice is not collected
        - the footer lines and the page’s number on every page of an invoice that runs on
        - a footer line wider than the page, broken onto the next line, on every page
        - a name or an address line wider than its column, all of it, line after line
        - no footer where the invoice carries none
        - Greek and Cyrillic in their letters, a character its font has no glyph for as ?, and the
          XML as written but for what XML cannot hold
    - where the page sets its text
        - (${name}) keeps every run of text between the margins, clear of every other
        - (${name}) leaves 5 mm at least between the foot and the text above it
        - (${name}) keeps the title and the facts to their place under the prefix ${prefix}, and all
          of them
        - goes on in the next line with a following page’s heading that an application’s wider
          typeface takes past the margin
    - a figure
        - of ${amount} reads ${page} on the page and ${xml} in the XML
        - taken off at the smallest amount reads -0,01, as one unit taken back at 0.01
    - the XML it carries
        - takes a line off as one unit taken back at a price that is not negative
        - names the categories and reasons EN 16931 asks for each treatment
        - outside the scope of VAT, names no VAT id and no rate, and identifies the seller otherwise
        - of a small business with a tax number only, identifies the seller by it
        - under the reverse charge, names both VAT ids
    - a cancellation invoice
        - is titled Stornorechnung on its page and in its metadata, and no document is a Gutschrift
        - names the invoice it cancels and why, beside its facts and under its title
        - states the cancelled amounts reversed, each line naming the line it cancels, and asks for
          nothing
        - names no way of paying, whatever payment method its record still carries
        - under the reverse charge states its tax as nothing, not as minus nothing
        - carries a credit note stating the cancelled invoice’s amounts, naming it and why
    - a replacement
        - is an invoice naming the invoice it replaces and why, and each line the line it replaces
        - paid already, states what was paid and that nothing is due, and names no way of paying
        - paid in part, announces the debit of what is left alone
    - a replacement that lowers a line
        - names, beside the counter-entry, the line it corrects, in the file and on the page
    - an invoice that corrects none
        - names no invoice it corrects and no reason
    - a font the application passes
        - is the one the page is set in

<!-- END proof -->

### SC-PRIC-043 — A change to a subscriber's tax origin applies from its next invoice

🟡 _(Decided, not yet delivered.)_ 💰 The change is recorded with its date, and a new tax identifier
is validated first (`SC-PRIC-040`). An invoice already issued keeps its treatment; one issued under
a detail that was wrong is corrected by cancelling it (`SC-PRIC-143`).

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-subscriber-says-whether-it-is-a-business.test.js`
    - the business status
        - changes as a change of the tax origin, recorded with its date and who made it
        - with ${what} is refused, and nothing moves
    - the changes of the tax origin
        - are listed the latest first, whichever way each arrived, and only those that moved it
- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - the tenant changes how it is reached
        - a change of the country is recorded with the user who made it, as the audit log tags them
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - the tax of an invoice
        - is the adapter’s, computed once per rate, with the treatment and the adapter recorded
        - is decided for the issuer the invoice names, where that is the contract’s and not the
          file’s
        - is decided anew for the subscriber as it stands when the invoice is issued

<!-- END proof -->

### SC-PRIC-044 — The German tax adapter covers Germany, businesses abroad and small businesses

🔵 _(Superseded on 2026-10-04 by `SC-PRIC-064`.)_ 💰 It is the first adapter and the template for
the others. It
treats a subscriber in Germany, business or consumer, at the German rate; a business in another
member state of the European Union with a validated VAT identification number under the reverse
charge, with both numbers and the note on the invoice; a business outside the European Union as not
taxable in Germany, with its note; and an issuer using the small business exemption without VAT and
with that note. A consumer outside Germany, and a business in another member state without a
validated number, are not supported yet and are refused (`SC-PRIC-039`). The adapter is a template,
not tax advice: the operator stays responsible for the tax it charges.

_Source:_ #276 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

### SC-PRIC-045 — Invoice dates and tax periods count in the installation's time zone

🟢 💰 `config/saas.yaml` names it. The issue date, the period a charge
covers, the due date and the periods the invoice register exports (`SC-ADM-043`) are days in that
zone, so an invoice issued half an hour after midnight on the first of January belongs to the new
year whatever the server's clock says (`SC-OPS-011`).

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-is-drawn-up-from-its-charges.test.js`
    - the days an invoice states
        - are read in the installation’s zone: a month starting at midnight in Berlin is that month
        - span every line: from the first day any covers to the last
        - belong to the new year half an hour after midnight on 1 January, whatever UTC says
        - belong to the old year until midnight in the zone
        - fall due the payment term after the issue date, across a month and a year
    - a calendar day in a zone
        - is the day the instant falls on there, on either side of midnight
        - is read in a named zone only
        - ends a period on the day before the moment it ends
        - moves on by whole days, through the end of February in a leap year
        - belongs to its year
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - the days and the number of an invoice
        - are counted in the installation’s zone: issued at 00:30 on 1 January in Berlin it is the
          new year’s first
        - fall due the payment term the file names after the issue date
        - carry the prefix the file names

<!-- END proof -->

### SC-PRIC-046 — An invoice states the day it is due

🟢 💰 An invoice collected by direct debit is due on the collection
date it announces (`SC-PRIC-028`), any other on its issue date plus the payment term named in
`config/saas.yaml`. An invoice still unpaid on that day holds its tenant back (`SC-PRIC-104`), and
a collection announced again with a later date leaves the due date as the invoice states it.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-is-drawn-up-from-its-charges.test.js`
    - the days an invoice states
        - are read in the installation’s zone: a month starting at midnight in Berlin is that month
        - span every line: from the first day any covers to the last
        - belong to the new year half an hour after midnight on 1 January, whatever UTC says
        - belong to the old year until midnight in the zone
        - fall due the payment term after the issue date, across a month and a year
    - how an invoice is paid
        - a direct debit is collected the lead time after the issue date, the day it falls due,
          under its mandate
        - the lead time counts in the installation’s zone, across a month and a year, whatever the
          payment term
        - a card is recorded with the invoice, which falls due the payment term after the issue date
        - without a payment method the invoice is not collected and falls due the payment term after
        - an invoice that asks for ${what} is collected with nothing
        - an invoice that asks for a cent is collected
        - refuses a direct debit without the mandate reference it would have to announce
        - is what the adapter is asked to check, the due date included
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - the days and the number of an invoice
        - are counted in the installation’s zone: issued at 00:30 on 1 January in Berlin it is the
          new year’s first
        - fall due the payment term the file names after the issue date
        - carry the prefix the file names
    - how an invoice is paid
        - a direct debit in use is announced with its mandate, collected and due fourteen days after
          the issue date
        - the lead time the file names counts instead, whatever the payment term
        - a card in use is recorded, and the invoice falls due the payment term after the issue date
        - without a payment method the invoice is not collected and falls due the payment term after
        - a direct debit without a mandate reference holds the invoice, which draws no number until
          the payment method is replaced
        - a direct debit without a mandate reference holds nothing where the invoice asks for
          nothing
        - is the payment method in use when it is issued: not the one it replaced, and a later one
          changes nothing
        - is the subscriber’s own, beside another subscriber’s
        - is collected with nothing where the invoice asks for nothing
- `packages/nest/tests/invoices-start-only-as-configured.test.js`
    - invoices start
        - where they are wired, the file names their range and term, an adapter decides and an
          issuer is named
        - with the quarter-hourly run unless the application leaves it out
        - not where the application wires them and the file names no range or term
        - not where the file names them and the application wires none
        - not without the ${port} of their documents, which the refusal names
        - not beside an archive that would let a document it keeps be changed, naming why
        - not without a tax adapter, nor without an issuer
        - not without a payment gateway, which the refusal names
        - and no wiring nor block at all is no invoicing, and starts

<!-- END proof -->

### SC-PRIC-047 — Every invoice reaches the subscriber by email, with its file attached

🔵 _(Superseded on 2026-10-20 by `SC-PRIC-094`.)_ 💰 Cancellation and replacement invoices as well,
sent to the invoice email on the subscriber's record once the document is archived
(`SC-PRIC-033`), so a subscriber who never signs in, or whose tenant is gone, still receives it.
A link in the message leads to the tenant's sign-in rather than to an address anyone holding it
could open. Where the subscriber's record no longer holds an invoice email, as `SC-PRIV-013`
allows once no claim is left, the operator enters an address to deliver to when cancelling the
invoice, and cannot cancel without one; the address is kept with the cancellation and its reason
and used for the replacement as well, rather than written back onto the subscriber's record. A
message that cannot be delivered is shown to the operator, and the invoice stays issued: delivery
is not what makes it an invoice.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIC-094 — Every invoice reaches the subscriber by email, with its file attached

🟢 💰 Cancellation and replacement invoices as well, sent to the invoice email on the subscriber's
record once the document is archived (`SC-PRIC-033`), so a subscriber who never signs in, or
whose tenant is gone, still receives it. A link in the message leads to the tenant's sign-in
rather than to an address anyone holding it could open. The operator may give an address to
deliver to when cancelling an invoice, and has to where the subscriber's record no longer holds
an invoice email, as `SC-PRIV-032` allows once no claim is left. Where one is given, the
cancellation invoice, its replacement and what the subscriber is told about collecting the
replacement (`SC-PRIC-028`, `SC-PRIC-101`) go there, one address for all of it; the address is
kept with the cancellation and its reason rather than written back onto the subscriber's record.
A message that cannot be delivered is shown to the operator, and the invoice stays issued:
delivery is not what makes it an invoice.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #334

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-invoice-document-is-archived-and-mailed.test.js`
    - an archived invoice’s mail
        - goes to the invoice email on the subscriber’s record, with the archived file attached
        - is sent once: the next run sends nothing again
        - held by another run is left to it
        - of two runs at the same moment goes out once
        - to a subscriber without an invoice email waits, recorded once, and goes out once one is
          entered
        - the mail refuses is shown to the operator without the address, and tried again by the next
          run
        - the mail refuses in words whose case changes their length still loses the address whole
        - that does not answer in time is held for its answer, and a late success is recorded
        - that fails after the timeout is let go for the next run
        - whose archived file no longer matches its checksum is not sent, and shown to the operator
    - the quarter-hourly run
        - issues an invoice, archives it and mails it in one run
        - whose archiving fails still mails, and the next run archives again
- `packages/nest/tests/an-invoice-is-cancelled.test.js`
    - the documents of a cancellation
        - go to the address given with the cancellation, and the record keeps its own
        - go to the invoice email on the record where no address was given
        - of a replacement cancelled in turn before it was sent go where each cancellation said
        - send the replacement’s notices where they sent the replacement, the record’s email beside
          it
        - reach a subscriber whose record holds no invoice email, the replacement’s notices too

<!-- END proof -->

(decided 2026-10-20)

### SC-PRIC-048 — A billing period whose charges are all zero issues no invoice

🟢 💰 A free plan does not use up an invoice number every period. A
charge of zero is invoiced beside charges that are not, and an invoice whose total a discount brings
to zero is issued, because it records the service and the discount.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-is-drawn-up-from-its-charges.test.js`
    - the charges one invoice issues
        - are those booked at the same moment under the same contract
        - come the oldest first, whatever order the journal hands them in
        - issue nothing where all of them are zero
        - keep a zero beside an amount, and a discount that brings the total to zero
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - a period whose charges are all zero
        - issues no invoice and draws no number
        - beside a period with an amount leaves that one to be issued

<!-- END proof -->

### SC-PRIC-049 — A subscriber's account is shown to the tenant's users holding the billing permission

🟢 💰 Balance, what is open, and the history, in the subscriber's one
live tenant (`SC-SCOPE-012`), to whoever holds the billing permission (`SC-UI-023`). An open balance
a customer cannot see is a surprise at the moment it becomes a problem; one they can see is something
they can act on. The account belongs to the subscriber and shows its amounts, which not every user of
a tenant is meant to see.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-tenant-reads-its-account.test.js`
    - a subscriber's account
        - of nothing open is no balance at all
        - owes what its open invoices still owe, and of that what is overdue
        - adds to the cent, as the amounts were written
        - leaves out what a cancelled invoice, a cancellation and a paid one would say
        - shows the credit beside what is owed, and sets neither off against the other
        - counts every credit still to be paid out, whatever it arose from
        - counts an invoice to be refunded before its credit is recorded, as the list says
        - counts it by its credit once that is recorded, and not twice
        - keeps each currency apart, the codes in order
- `packages/nest/tests/a-tenant-reads-its-invoices.test.js`
    - a tenant's account
        - adds up what its subscriber’s invoices owe, of that what is overdue, and its credit beside
          it
        - counts an earlier tenant’s invoices joined into the subscriber, read past the tenant
          policy
        - of a tenant without a subscriber is empty
        - is served for the tenant of the session, and a request that carries none is refused
- `packages/ui-vue/tests/a-tenant-reads-its-account.test.js`
    - the tenant's account
        - is read under the prefix the app gives, and the part is shown
        - answered ${status}, is a part not for this user, not an error
        - that fails otherwise is an error the page reports
        - answered without balances is an error, not a subscriber that owes nothing
        - is read once without being asked
    - the day a direct debit paid now is collected on
        - is carried as the server says it
        - is none where the server does not say
    - paying what is open now
        - pays under the prefix the app gives, keeps what it set going, and reads the account again
        - that the server refuses is kept as an error, and the account is not read again
- `packages/ui-vue-tenant/tests/component/a-tenant-finds-its-billing-under-billing.test.ts`
    - the account, at the top of the billing section
        - says what is open, of that what is overdue, and beside it the credit to be refunded
        - says only what is open where nothing is overdue, and no credit where none is owed
        - says so where nothing is open
        - writes each amount in its own currency, as the app formats it
        - calls a credit a Guthaben in German, never a Gutschrift
        - stands above the invoices
        - is not there for a user the server does not let see it
        - that could not be read says so

<!-- END proof -->

### SC-PRIC-061 — A derived amount is rounded the way a person computing it by hand rounds

🟢 💰 A discount taken as a percentage, gross from net and net from gross, the tax a gross amount
includes, and the share of a price a part of a period costs are each computed from the decimals the
amounts and rates were written as, and rounded once, to the cent, half away from zero. 5 % of 20.10
is 1.01, and 11.50 net at 19 % is 13.69 gross — what an accountant, an import into the bookkeeping
and a customer with a calculator arrive at, not a cent less because a binary fraction lay just
below the half. A percentage discount rounds the discount and takes it off, the same way for a promo
code and for a promotion.

_Source:_ #370

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/money-is-rounded-as-written.test.js`
    - the cases a binary double gets wrong
        - 5 % of 20.10 is 1.01
        - 25 % of 9.54 is 2.39
        - 11.50 net at 19 % is 13.69 gross
        - 13.50 net at 19 % is 16.07 gross
    - a half cent
        - rounds up
        - and the value just below it rounds down
        - a credit rounds away from zero, mirrored
        - zero stays zero
    - against whole-number arithmetic
        - a percentage of a price
        - gross from net, net from gross, and the tax a gross amount holds
        - a share of a price for part of a period
    - a sum, and a difference
        - is taken from the decimals, not from their binary difference
        - of any number of cent amounts is their sum in cents
        - of nothing is 0
    - a sum of shares
        - is rounded once, not share by share
        - of different periods is exact at the half cent
        - takes a negative one off, and mirrors a credit
        - of one is that share
        - of nothing is 0
    - an amount that is not a number of any kind
        - NaN is refused rather than rounded
        - Infinity, either sign, is refused rather than rounded
- `packages/core/tests/promotion-helpers.test.js`
    - applyPromo
        - a percentage takes off its discount rounded, as a promo code does
- `packages/nest/tests/an-offer-is-concluded-with-its-contract.test.js`
    - concluding an offer
        - refuses an offer whose gross was rounded a cent short, rather than conclude another total
- `packages/nest/tests/an-upgrade-runs-inside-the-paid-period.test.js`
    - half of a price that ends on an odd cent
        - is charged as 0.58 for the rest of the period
        - and is 0.58 of rest a new period is reduced by
- `packages/nest/tests/promo-calculator.test.js`
    - a percentage discount on a half cent rounds the way a person computing it rounds

<!-- END proof -->

### SC-PRIC-062 — A period from a retirement's date is charged at the replacement's price

🔵 _(Superseded on 2026-12-29 by `SC-PRIC-156`.)_ 💰 A plan line of the version being retired prices
no period that starts on or after the date the subscriber was told. Such a period waits, uncharged,
for the contract the move writes, and is then charged at the replacement's price — also where the
move is written after the period has ended, or an application wrote a contract on the retired
version in between. A contract a retirement writes, by its move or by the switch it offers, adds no
prorated difference: it is not an upgrade the subscriber chose.

_Source:_ #357

### SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced

🟢 💰 A plan line of the version being retired waits, uncharged, for every period that starts on or
after the date the subscriber was told, as long as a run can still make the move. Made, however
late, the move prices those periods at the replacement's price, also where they are over by then.
Where no move can come any more — because the subscriber changed the plan, took a newer version,
came back or concluded an offer after the end, because the subscription ended with no contract left
to succeed, or because the tenant is deleted — each such period is charged under the contract that
was in force, at the lower of its price and the one announced for the same rhythm. An add-on the
replacement includes ends on that date, or on the day it was booked where that is later: nothing is
charged for it from then, and what was paid beyond is credited, also where the plan chosen does not
include it and where it was cancelled to a later day: on the invoice of the plan's period where that
begins on the same day, and on one of its own otherwise. The preview says that day, and that the
add-on can be booked again.

At 49 a month, replaced by 52 from 1 December and changed to a plan at 99 on the 10th, December
costs 49.00 and 35.48 for the rest of the month; replaced by 47 it costs 47.00 and 36.90. What the
subscriber is shown before they confirm names those periods beside the price, also in the same
rhythm (`SC-CHG-053`). They are written with what was asked for: refused, it charges none of them,
and a later move charges them at the replacement's price. A change that leaves the retired version
inside a period that began before the date counts its difference from the price announced, as after
a move on time. A contract a retirement writes, by its move or by the switch it offers, adds no
prorated difference: it is not an upgrade the subscriber chose.

Where it stops:

- a period of the plan that began before the date keeps its price to its end;
- a period in which the tenant was under no contract is not charged (`SC-SUB-055`), nor is what
  waited for a move where the contract ran out while the subscription runs on and no contract
  follows (`SC-PRIC-154`);
- where the application does not say which version a subscription is on, the period waits;
- a move made between what the subscriber was shown and what they confirm charges its own price.

_Source:_ #357, #339 (decided 2026-12-28)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - a run after the subscription ended: the last month is charged at the replacement, once
        - a cancellation on the last day beside the run, ${order}: one move, the last month charged
          once
    - a plan taken in place of a retirement’s move that was due, against PostgreSQL
        - what
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - a run after the subscription ended: the last month is charged at the replacement, once
        - a cancellation on the last day beside the run, ${order}: one move, the last month charged
          once
    - a plan taken in place of a retirement’s move that was due, against PostgreSQL
        - what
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
- `packages/nest/tests/a-change-and-a-move-are-both-made-after-the-end.test.js`
    - both runs come only after the subscription ended
        - ${what}: both are made, each month at its price, and once
- `packages/nest/tests/a-due-move-is-made-before-what-ends-the-subscription.test.js`
    - a move that is due and not made, ${where}
        - is made before the tenant comes back, who is asked again once, and January charged,
          ${what}
        - is made before an offer is concluded after the end
        - is made before the subscription ends at once, and the tenant asked again once
- `packages/nest/tests/a-retired-version-is-charged-to-its-date.test.js`
    - a period from the date the subscriber was told
        - waits while the subscription is on the version retired, and is charged from the move
        - is charged from a move written after it ended, and so is every period in between
        - is not charged from a contract an application wrote on the version retired in between
        - costs what they paid before where they left for another plan before any move, and the
          change counts from there
        - waits with the add-ons the contract names, which are charged with the plan once it is
          moved
        - a period that starts before the date is the version retired’s, at its price
        - a contract a retirement writes adds no difference inside a period the version left priced
    - April, begun on the date, once the subscriber left the version on the 20th without a move
        - what
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a contract a retirement writes
        - marks its plan line with the retirement, and adds nothing to the move
- `packages/nest/tests/the-run-ends-a-contract-left-open.test.js`
    - a contract that begins after the end: December is charged at its price before it is ended
- `packages/nest/tests/the-time-since-a-retirements-date-is-charged-where-no-move-came.test.js`
    - a tenant takes another plan while the move that was due has not been made
        - what
        - names every period that waited, for the whole subscription
        - by the year, the newer version credits what is left of the year of an add-on from the date
        - says of an add-on the replacement alone includes that it ended on the date, and that its
          feature goes
        - says without an amount that an add-on ended on the date, where nothing was paid past it
        - costs the same where nobody can remove what keeps the move from being made
    - a change of the tenant’s own is due before the move, and nobody makes it
        - what
        - the add-on, paid for past the date, is credited from the date as shown: ${what}
        - what the next run credits for another add-on is not named beside the one that ends
        - one made on the date of the move leaves nothing behind: the add-on runs on beside it
    - the subscription ends while the move that was due has not been made
        - at once, ${what}
        - at once on ${when.slice(0, 10)}, with DMS paid for past the date: its credit is named with
          the rest
        - an add-on ended at once charges nothing that waits for the move, and names nothing
        - ${what} at once, where the move tried first charged what came before its date: the page
          asks again
        - and the tenant comes back ${what}
    - the tenant left the version, and nothing was charged or credited since the date
        - the first run charges December and credits DMS from the date, the second nothing
        - an add-on that ran on past the change is not credited as the subscription ends ${how}
    - the version the tenant left for is retired in turn, and that move is not made either
        - an add-on it includes ends on the second date and not on the first: ${what}
        - what is left of an add-on paid by the year is credited from the second date
    - a change of the tenant’s own is due before the move, and a run still makes it
        - ${what}: the change made ${when}
        - the operator reads no credit from the date once the subscription is over, and none is
          booked
        - the tenant takes BUSINESS in its place: DMS is credited from the date, once and as shown
        - the tenant ends the subscription at once beside a change ${what}: credited as shown
        - the tenant ended the subscription at once and comes back › on BUSINESS: the days until the
          end are charged as shown
        - the tenant ended the subscription at once and comes back › through a checkout offer: the
          days until the end are charged
    - no run makes moves of retirements, and the tenant takes the year
        - December is charged before the year begins, ${what}
    - no run makes moves of retirements, and the tenant books an add-on that includes theirs: the
      credit from the date is shown
    - a move that is made after all
        - costs the replacement from the date, where the click before it was refused
        - ${ends} ended at once in between: the question says ${says}
        - costs the replacement from the date, where an add-on was ended at once in between
        - waits, uncharged, while the tenant does nothing
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - a change says which add-ons it ends and what it credits for them
        - an add-on that ended on the date of a retirement nobody made: since when, once

<!-- END proof -->

### SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement

🟢 💰 An add-on that runs on beside the replacement is charged at its price beside it for every period
that starts on or after the date the subscriber was told, whether the application renews the period
before the move or after it, and however late the move is made. While the move is due and not made,
the account charges nothing from its date on, the add-ons included, as it does for a scheduled
change (`SC-PRIC-155`); the move then charges each period since the date once. So it is with a trial
that ends on that date and is converted before the move: its first periods are charged with the
move, the add-ons at what they cost beside the replacement. With the plan at 49 replaced by one at
99 on 1 December, and an add-on at 5 beside the first and 3 beside the second, November costs 54 and
every month from December 102.

Where it stops:

- a period of the add-on that began before the date keeps its price to its end, and nothing of it is
  prorated;
- a period in which the tenant was under no contract at any moment is not charged, however late the
  move is made (`SC-SUB-055`);
- where the contract ran out after the date while the subscription runs on, the account goes on
  waiting, the add-ons included, and the move charges what waited once it is made under a later
  contract. Until then all of it stays uncharged, also the time under a contract that began and
  ended in between; and where no contract follows, it stays so, also as the tenant is deleted;
- where the tenant then chooses or activates a plan themselves, be it the replacement, no move is
  made any more, and the time before is charged as `SC-PRIC-156` says;
- an add-on booked between the date and a late move costs for its first period what the tenant was
  shown;
- an add-on the tenant moves to a newer version themselves between the date and a late move is
  charged at its price beside the version retired for each period from that date until it moved;
- a move that fails at every run leaves the tenant uncharged, add-ons included, until somebody
  removes the cause or the tenant leaves the version;
- where no move comes any more (`SC-PRIC-156`), an add-on that ran on is charged at the lower of its
  prices beside the two versions.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - two renewals before the run: an add-on costs what it costs beside the replacement
        - the account charged at the moment of the run: each month once, and at that price
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - two renewals before the run: an add-on costs what it costs beside the replacement
        - the account charged at the moment of the run: each month once, and at that price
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
- `packages/nest/tests/a-switch-a-move-and-a-change-of-one-day-cost-the-same-in-any-order.test.js`
    - a switch, a move and a change of rhythm due on one day
        - made on ${day}, ${order.join(', then ')}
        - chosen while the change fails: the move is made, the choice refused, and the months cost
          the same
- `packages/nest/tests/what-an-add-on-costs-from-a-retirements-date.test.js`
    - from the date the tenant was told, whenever the move is made
        - ${what}: ${late.join(' / ')}, moved ${when}
        - what BUSINESS includes is not charged from the date, so nothing of it is given back
    - an add-on booked or ended between the date and the move
        - costs what the booking showed first, and 3 from January: moved ${when}
        - cancelled for the end of December, it costs 3 that month: moved ${when}
    - what comes due beside the move
        - Scan retired on the same day costs 18 beside BUSINESS from then: ${order}
        - from the year into the month on the same day, ${what}: both made ${when}
    - while the move fails at every run
        - nothing is charged from the date, and each period once it is made
        - an add-on is charged at the lower of its two prices before its tenant is erased, which
          leaves no move to wait for
        - where nothing makes a retirement’s moves, the account waits for none: 49 of 99, and 3 of 5
    - a trial that ends on the date
        - is charged the same, ${agreed}, converted ${order}
        - the conversion answers nothing charged while the move is still to come
    - an add-on that ends beside another while the move is due
        - a booking has the move to ${to} made first, and credits the rest when asked again
        - a booking is not held up by a move to ${to} that cannot be made, which credits it later
        - an end undone costs the same with the move to ${to} made ${when}
        - one that ends no other has the move made first too, and is made when asked again
    - what a move left to a change that is never made is written when the tenant acts
        - each month is charged once and at its price: moved ${moved}, choosing ${chosen} on
          ${on.slice(0, 10)}

<!-- END proof -->

### SC-PRIC-063 — After a free switch to a dearer replacement, the price is held until the date

🟢 💰 The contract the switch writes names the replacement at its own price and holds the
difference as a discount line until the date the subscriber was told. The journal takes it off every
period on the replacement that starts before that date, also where a later contract was written in
between; a period that starts on the date or after it is charged in full. Leaving the replacement
ends it, and a change of rhythm moves what is left of it to the first period in the new rhythm,
once, as it does for every agreed discount.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retired-version-is-charged-to-its-date.test.js`
    - the price a switch holds
        - takes the difference off each period before the date, and nothing from it
        - stays where it was agreed when a contract is written again before the date
        - ends when the subscriber leaves the version switched to
        - a cheaper replacement holds nothing: its price applies from the next period
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a contract a retirement writes
        - holds the price of a switch to a dearer replacement as a discount line until the date

<!-- END proof -->

### SC-PRIC-064 — The German tax adapter decides Germany, businesses abroad and small businesses

🟢 💰 `@saasicat/tax-de` is the first adapter and the template for the others. For an issuer in
Germany it decides:

- a subscriber in Germany, business or consumer: the German standard rate in force on the last day
  of the period the charge covers, that day counted in the installation's time zone
  (`SC-PRIC-045`);
- where the issuer declares the small business exemption, an option of the adapter: a subscriber in
  Germany without VAT and with the note § 19 UStG asks for, in German; the exemption reaches
  subscribers in Germany only;
- a business in another member state of the European Union with a validated VAT identification
  number: the reverse charge, with the note § 14a (5) UStG asks for and its English beside it,
  provided the issuer has a VAT identification number of its own for the invoice to name beside the
  subscriber's;
- a business outside the European Union: not taxable in Germany, with a note saying so in German
  and English.

Every other case is answered as not supported and refused (`SC-PRIC-039`): an issuer outside
Germany, a subscriber whose country or business status is not stated, a consumer outside Germany, a
business in another member state without a validated number, a validated number of another state
than the billing address, a German one included, a number of a member state with a billing address
outside the European Union, a reverse charge for an issuer without a VAT identification number, a
subscriber in Monaco, which belongs to the French VAT territory, and a period ending before the
first rate the adapter knows. A note is recorded word for word with
the contract and the invoice. A VAT identification number is checked through VIES, naming the issuer's
own number as the requester where it has one, so the answer carries the request identifier that
confirms it; a number VIES cannot read as one is a completed check that found it invalid, and an
error, a timeout or an answer the adapter cannot read is a check that did not complete
(`SC-PRIC-040`). The adapter is a template, not tax advice: the operator stays responsible for the
tax it charges.

_Source:_ #331 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/tax-de/tests/a-charge-is-decided-by-german-law.test.js`
    - a charge for an issuer in Germany
        - to a subscriber in Germany carries the German rate, business or consumer or not stated
        - to a business elsewhere in the Union with a validated number is under the reverse charge
        - to a business outside the Union is not taxable in Germany
        - by a small business is free of VAT for a subscriber in Germany, and only there
        - names the adapter and the version it was published as on every treatment
        - the CommonJS build reads the same version
    - a case the adapter does not decide is refused, saying why
        - an issuer outside Germany, or one whose country is not configured
        - a subscriber whose country is not known
        - a consumer outside Germany, in the Union or beyond it
        - a subscriber outside Germany who has not said whether it is a business
        - a business elsewhere in the Union whose number is entered but not validated
        - a reverse charge for an issuer without a VAT identification number, small business or not
        - a validated number of another member state than the address, a German one included
        - a number of a member state with an address outside the Union, validated or only entered
        - a number is one of a member state by its prefix and the format of that state, not its
          first letters
        - a business in Monaco, which belongs to the French VAT territory
    - the rate is the one in force on the period's last day, in the installation's time zone
        - each change, on its last day and the millisecond after
        - a period ending before the first rate the adapter knows is refused
        - the same period ends on another day in another zone, and takes the rate of that day
        - a malformed period or zone is an error on every path, not only where a rate is looked up
        - a period that does not end after it begins, or a zone nobody knows, is an error
- `packages/tax-de/tests/a-vat-id-is-checked-through-vies.test.js`
    - the request names the number, and the issuer as requester where it has a number
        - with the number of the issuer: prefix and rest of both
        - without one: the number alone

<!-- END proof -->

### SC-PRIC-065 — Gross, net and tax are one calculation at the rate that applies, stated once

🟢 💰 Gross follows from net and the rate that applies — the file's rate where `config/saas.yaml`
names no tax adapter, and where it names one, the rate the adapter decides for the subscriber, or
for a subscriber in the issuer's country while the subscriber is not known yet. The tax contained in
a gross amount follows from the same rate. Both are rounded once and mean the same thing everywhere
they appear. How a tenant is told them before it confirms an amount: `SC-PRIC-110`, `SC-PRIC-122`.

_Source:_ #331 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-takes-the-rate-its-tax-adapter-decides.test.js`
    - a contract takes the rate the tax adapter decides for its subscriber
        - a subscriber in Germany: 19 %, the code is 8.40 € net, the treatment recorded
        - a business in Austria with a validated number: reverse charge at 0 %, and the code takes
          10 € off
        - a business in Switzerland: not taxable, at 0 %
        - a consumer in France is refused with the adapter sentence, and nothing is written
        - a business in Austria whose number is not validated is refused
        - a contract handed over at a rate other than the decided one is refused, naming the field
        - a subscriber the adapter cannot treat gets no new contract: refused before a change moves
          anything
        - a change that ends in no contract asks for the party alone
        - the question before a change is asked over the contract it ends in: its start, its rhythm
          and its end
        - a successor is decided before the contract in force ends, so a refusal leaves that one
          running
    - a sign-up concludes its offer at the rate decided for the subscriber it creates
        - a consumer in Germany: 19 %, the treatment recorded
        - a business in Switzerland: not taxable, every line at 0 %
        - a business in Austria is refused before anything is written: nothing of a subscriber not
          created yet is validated
        - a business in Austria whose number step 4 checked: reverse charge, and the check kept with
          the subscriber
        - a consumer in France is refused before anything is written
        - a tenant with its subscriber already is refused as such, before the new details are asked
          about
        - a tenant with its subscriber already is decided from that one
- `packages/nest/tests/the-shown-rate-is-the-adapters-for-the-issuers-country.test.js`
    - the shown rate is the tax adapter answer for the issuer country
        - the adapter is asked for a subscriber in the issuer country whose other details are
          unknown
        - the pricing page shows it, and says it is the rate for the issuer country
        - a rate passed beside the adapter is refused, not shown
        - without an adapter the page shows the rate passed, for everybody
        - the configurator shows the adapter rate, and refuses a provider rate beside it
        - the admin manifest shows it, in the application as composed
        - without an adapter the configurator needs the provider rate

<!-- END proof -->

### SC-PRIC-066 — An installation sells in one currency, and its rate comes from one source named once

🟢 💰 The currency is named once, and changing it after contracts exist is a migration rather than
an edit, because a currency change must not silently relabel history. The rate comes from one
source: `vatRate`, required even when it is zero, where the installation names no tax adapter, or
the adapter named under `tax`, which then decides every rate and needs the installation's time zone
(`SC-PRIC-045`). A file naming both, or neither, does not load, and says which line to change; an
application that binds an adapter the file does not name, or names a rate beside one, does not
start.

_Source:_ #331 · #217 · #214

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-file-names-its-rate-or-its-tax-adapter.test.js`
    - a file names its rate or its tax adapter, one of the two
        - vatRate alone loads, as it always did
        - tax with a time zone loads, without vatRate
        - both are refused, naming the vatRate line
        - neither is refused, naming vatRate as Ajv did while it was required
        - tax without a time zone is refused, naming timeZone
        - a time zone the runtime does not know is refused, naming it
        - the refusals hold when the caller skips the cross-field checks
    - the bound adapter is the one the file names, and it can decide
        - a file with vatRate and no bound adapter takes the file rate
        - a file naming tax with the factory bound shows the adapter rate for the issuer country
        - the start is refused when ${name}
        - the start is refused when the adapter cannot decide a charge in the issuer country
        - a case the adapter does not support is refused with 422 and its sentence

<!-- END proof -->

### SC-PRIC-067 — A contract records the rate and the treatment it was concluded at

🟢 💰 A contract concluded at 19 % records 19 % for its term, whatever the rate of the file later
becomes. Where a tax adapter decides, a contract records the rate and the treatment decided for its
subscriber's origin when it was concluded, with the adapter's name and version; every later
contract — a plan change, an add-on, a refresh — is decided again from the origin as it stands, and
one whose stated rate is not the decided one is refused rather than written.

_Source:_ #331 · #217 · #214

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-takes-the-rate-its-tax-adapter-decides.test.js`
    - a contract takes the rate the tax adapter decides for its subscriber
        - a subscriber in Germany: 19 %, the code is 8.40 € net, the treatment recorded
        - a business in Austria with a validated number: reverse charge at 0 %, and the code takes
          10 € off
        - a business in Switzerland: not taxable, at 0 %
        - a consumer in France is refused with the adapter sentence, and nothing is written
        - a business in Austria whose number is not validated is refused
        - a contract handed over at a rate other than the decided one is refused, naming the field
        - a subscriber the adapter cannot treat gets no new contract: refused before a change moves
          anything
        - a change that ends in no contract asks for the party alone
        - the question before a change is asked over the contract it ends in: its start, its rhythm
          and its end
        - a successor is decided before the contract in force ends, so a refusal leaves that one
          running
    - a contract is decided for the party it copies, read once
        - an address cleared while the contract is written: the contract names the complete one it
          was checked on
        - a country changed while a successor is written: the successor names the country its rate
          was decided for
    - a sign-up concludes its offer at the rate decided for the subscriber it creates
        - a consumer in Germany: 19 %, the treatment recorded
        - a business in Switzerland: not taxable, every line at 0 %
        - a business in Austria is refused before anything is written: nothing of a subscriber not
          created yet is validated
        - a business in Austria whose number step 4 checked: reverse charge, and the check kept with
          the subscriber
        - a consumer in France is refused before anything is written
        - a tenant with its subscriber already is refused as such, before the new details are asked
          about
        - a tenant with its subscriber already is decided from that one
    - a plan change is frozen at the rate decided for the subscriber
        - a business in Switzerland: 0 %, the treatment recorded
        - a consumer in France gets no contract
- `packages/nest/tests/an-operator-carries-a-vocabulary-into-running-contracts.test.js`
    - where a tax adapter decides
        - the features are carried over while the rate decided for the subscriber stands
        - a subscriber the adapter now decides another rate for is refused in the preview and in the
          run
        - a subscriber the adapter supports no treatment for is refused with its sentence
        - a features refresh keeps the agreed parties, so an address emptied since does not hold it
          back
        - a full re-freeze copies the parties anew, and an incomplete address refuses it
        - re-freezing in full at a newly decided rate is a change of money, refused
- `packages/nest/tests/an-upgrade-runs-inside-the-paid-period.test.js`
    - a plan change asks the party about the contract it ends in
        - one made today: from today, in the rhythm asked for
        - one made today in a trial ends in no contract: the party is asked, the tax is not
        - one scheduled: from the date it takes effect, before anything is scheduled
- `packages/nest/tests/subscription-contract-service.test.js`
    - the money facts a contract inherits from its offer
        - the rate the offer states is recorded as the percentage it is
        - and the rate it records explains the tax it records
        - every line names the currency the offer froze
        - and the tax on each closes the gap between its own net and gross
        - the discount the offer implies carries a negative tax, not a positive one

<!-- END proof -->

### SC-PRIC-068 — A new subscriber is asked about before it exists

🟢 💰 Where a tax adapter decides, a sign-up's step 4 and an application creating a subscriber of its
own ask it first, outside any transaction, from the details as given. Only where it supports no
treatment and a VAT identification number is given is the number checked, with the service the
adapter names, and the adapter asked again from the check: which numbers a treatment depends on is
the adapter's to say. A case it still does not support is refused with its sentence. A check that
does not complete refuses the step, to be tried again later, and is never read as a validation. The
check is kept with the subscriber it becomes, and a check of another number than the subscriber's is
refused before anything is written. This is the part of `SC-PRIC-039` and `SC-PRIC-040` that comes
before a subscriber exists.

_Source:_ #331 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-new-subscriber-is-assessed-before-it-is-created.test.js`
    - an application asks before it creates a subscriber
        - a subscriber in Germany is treated as given: no number is checked
        - a business in Austria: its number checked as it will be held, and the check attached
        - a consumer outside Germany with a number: checked, and still refused with the adapter
          sentence
        - a check that does not complete is a 503 naming the adapter and why, never a validation
        - an adapter that fails is not taken for a refusal: its error comes through
        - without an adapter the details come back as they are, nothing checked
    - a subscriber created with a check keeps it
        - the attached check is recorded, and the number counts as validated
        - a check is recorded only on the transaction the subscriber is created on
        - assessed details need the transaction even where no check was needed
        - a check of another number is refused before anything is written
        - created without a check, no number counts as validated
- `packages/nest/tests/a-sign-up-activates-on-a-confirmed-payment-method.test.js`
    - where a tax adapter decides, step 4 asks it before the gateway form opens
        - a business elsewhere in the Union: its number is checked once, kept, and the form opens
        - and the subscriber it becomes takes the check over, so its number counts as validated
        - ${what} is refused, nothing is kept, and the form does not open
        - where no form can open, the adapter and the number service are not asked at all
        - a repository that does not keep ${dropped} is a wiring error in step 4
        - a business outside the Union is not taxable as given: its number is not checked
        - it is asked over the contract the sign-up will have: a year, where a yearly rhythm was
          chosen
        - without an adapter the business status is kept, and nothing is checked
        - a business status that is not true or false is refused at the door

<!-- END proof -->

### SC-PRIC-069 — With a tax adapter, a contract names its subscriber only with a complete address

🟢 💰 Every contract names its subscriber with the address an invoice names: street and number,
postal code, city and country (`SC-PRIC-032`). Where `config/saas.yaml` names a tax adapter, a
contract is concluded only for a subscriber that has all four, whichever way it comes about — a
sign-up, an offer, a plan change, an add-on, a full re-freeze. The refusal names the empty fields,
before the adapter is asked. A refresh that keeps the parties a running contract already names is
not refused, and without an adapter nothing changes. This is the part of `SC-PRIC-032` a contract
holds; the invoice's part comes with the invoices.

_Source:_ #331 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-takes-the-rate-its-tax-adapter-decides.test.js`
    - where a tax adapter decides, a contract copies a complete invoice address
        - a subscriber without part of its address gets no contract, the empty fields named
        - and is refused before a change moves anything, but not for a change in a trial
        - a sign-up whose details lack the address is refused before any transaction
        - an empty country is a gap in the address, named before the adapter is asked
        - the address is asked before the tax: an incomplete one in France names the address
    - a contract is decided for the party it copies, read once
        - an address cleared while the contract is written: the contract names the complete one it
          was checked on
        - a country changed while a successor is written: the successor names the country its rate
          was decided for

<!-- END proof -->

### SC-PRIC-070 — The operator and the tenant see what holds a subscriber's next contract back

🟢 💰 Where a tax adapter decides, a subscriber's standing is computed when it is read, from the
record and the adapter as they are then: the empty fields of its address, and the adapter's sentence
where it supports no treatment for the subscriber as it stands. The operator sees it beside the
tenant, with the subscriber's address, whether it acts as a business, its VAT identification number
and whether the check that counts found it valid; the lists of tenants and of subscriptions mark each
tenant held back, and ask only where an adapter decides. The tenant sees it with its billing details,
beside whether it acts as a business. An adapter that fails is not read as a refusal: its error comes
through. This is the part of `SC-PRIC-032` and `SC-PRIC-039` that shows the operator a subscriber
waiting and why; `SC-PRIC-112` names the same reasons to a tenant before it confirms.

_Source:_ #331 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-subscriber-shows-what-holds-its-next-contract-back.test.js`
    - what holds a subscriber’s next contract back
        - nothing, for a consumer in Germany with its address
        - the empty fields of its address, in the order an invoice names them
        - the adapter sentence, for a case it supports no treatment for
        - a business in Austria: held back until its number is validated, then not
        - an adapter that fails is not read as a refusal: its error comes through
        - a tenant without a subscriber is told so
        - without an adapter nothing holds a contract back, so there is no answer
- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - the tenant sees what holds its next contract back
        - nothing, with its address complete in a case the adapter treats; and whether it acts as a
          business
        - the fields of its address that are empty — and none once it fills them in
        - the adapter sentence where it treats no such case — and none once the country it can treat
          is named
        - an empty field of the address is named though the application keeps the address elsewhere
- `packages/nest/tests/an-operator-sees-a-tenants-subscriber.test.js`
    - the operator sees a tenant's subscriber beside the tenant
        - its address and tax details, and that nothing holds its next contract back
        - a VAT id counts as validated where the check that counts found it valid
        - the empty fields of its address, and the adapter sentence, where they hold it back
        - a tenant without a subscriber has none to show
        - an unknown tenant is answered as not found, by code, and no subscriber is read
        - the tenant is found and its subscriber read outside the tenants' row-level policy
    - the tenants of a list whose subscriber is held back
        - each named with what holds it back; the ready ones and those without a subscriber are left
          out
        - one tenant as the query sent it, where the pipe does not transform: still that tenant
        - only among the tenants named
    - where no tax adapter decides
        - the subscriber is shown without a standing, and the lists are not asked to mark one
- `packages/ui-vue/tests/component/lists-mark-a-held-back-subscriber.test.ts`
    - the tenant list
        - marks the tenants held back, each with its reason, and asks once for the page
        - without a tax adapter it asks nothing and marks nobody
    - the subscription list
        - marks the tenant of each subscription held back, beside its name
- `packages/ui-vue/tests/component/tenant-detail-shows-the-subscriber.test.ts`
    - the tenant detail shows the tenant's subscriber
        - whom the contracts are concluded with, and the way into its record
        - a warning names each reason the next contract is held back
        - a tenant without a subscriber says so, and offers no record
        - a read that fails says so
        - without the capability, nothing is asked and no section is shown
- `packages/ui-vue/tests/tenant-subscriber-resource.test.js`
    - tenantsResource.subscriber
        - asks for the tenant's subscriber, with its slug escaped
        - an answer with no body is an error, not a tenant without a subscriber
    - tenantsResource.subscriberAttention
        - names each tenant once, and answers what the server holds back
        - no tenants, no request
    - a list of many tenants
        - is asked in parts a proxy lets through, and answered whole: ${question}
        - is asked one part after the other: ${question}
- `packages/ui-vue/tests/use-subscriber-attention.test.js`
    - useSubscriberAttention
        - asks once for the tenants shown, and answers each by its id
        - with ${label}, nothing is asked and nobody is held back
        - an empty list asks nothing
        - another page of tenants is asked about again
        - a read that fails leaves an error, and nobody marked
- `packages/ui-vue/tests/use-tenant-subscriber.test.js`
    - useTenantSubscriber
        - where the manifest announces the subscriber, it is read for the tenant
        - with ${label}, nothing is asked and nothing is shown
        - another tenant is another subscriber, and no tenant asks nothing
        - a read that fails leaves an error and no subscriber
- `packages/ui-vue-tenant/tests/component/a-tenant-finds-its-billing-under-billing.test.ts`
    - what holds the next contract back
        - the customer type is shown with the identity, as the operator keeps it
        - the empty address fields by their labels, then the adapter sentence
        - once the tenant fills the address in and nothing holds it back, the notice goes
        - where ${label}, there is no notice

<!-- END proof -->

### SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at

🟢 💰 The amounts a tenant confirms are net. Each answer a tenant reads before it confirms one — the
preview of a plan change and of an add-on booking, the offer of a newer version of its plan or of
an add-on, the terms of an early move off a retired version of either, the terms of taking a
cancelled add-on back, and the terms of coming back — names the tax of this tenant's own subscriber
for the period the invoice will ask about: the treatment and the rate the tax adapter decides, the
file's rate where `config/saas.yaml` names no adapter (`SC-PRIC-066`), or that it is not decided
yet, with the empty fields of the address or the adapter's refusal. The tenant's page says it once
beneath the amounts, in one sentence per treatment, and holds no rate of its own: a small
business's exemption, the reverse charge and a supply not taxable in the issuer's country each read
as what they are, never as a rate of zero. Where the answer names no tax — an older server, an
installation that writes no contracts, a term that rides on the tenant's usage or its list of
add-ons while the adapter fails (`SC-PRIC-112`) — the page says only that the amounts are net.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-plan-change-ends-the-add-on-it-includes.test.js`
    - a plan change made now states the tax it is charged at
        - its rate is decided over the period the invoice covers, not a month from today
        - a downgrade, which waits for the end of the term, states the rate of its first period and
          no gross
        - an activation onto a plan that does not go up is taxed over the window it opens today, not
          from the end of the term
        - an activation onto a plan that goes up is taxed over the window it opens today too, and
          quotes no gross of the difference
        - without a subscriber service it states neither
- `packages/nest/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - the tax a tenant coming back is told
        - without a tax adapter, the file’s rate — the rate its contract is priced at
        - with an adapter, ${name}: the kind beside the rate its contract is priced at
        - its rate is decided over the first period, as its contract’s is
        - without a subscriber service it states no tax
- `packages/nest/tests/a-tenant-is-told-the-tax-of-what-it-confirms.test.js`
    - the tax a tenant is told, where a tax adapter decides
        - a subscriber in Germany: the standard treatment at 19 %
        - a business in Austria with a validated number: reverse charge at 0 %
        - a business in Switzerland: not taxable, at 0 %
        - a small business issuer: the kind the adapter decides, at 0 %
        - the adapter’s note is the document’s, and is not part of the answer
        - a business in Austria whose number is not validated: undecided, with the adapter’s
          sentence
        - a consumer in France: undecided, with the adapter’s sentence
        - an address with gaps: undecided, the gaps named, and the adapter not asked
        - a tenant without a subscriber: undecided, with nothing to name — not an error
        - an adapter that fails, rather than refuses, fails the answer
        - each tenant is told the tax of its own subscriber
    - the rate is the one of the period asked about, read on its last day
        - a period that ${name}: ${rate} %
    - the tax a tenant is told, without a tax adapter
        - the file’s rate, for every subscriber, the record not read
        - a file rate of 0 is said as 0
    - the taxes of amounts a page lists side by side
        - each period is decided on its own, for the tenant’s own subscriber
        - a refusal and a gap are answered as a confirmation answers them
        - an adapter that fails leaves the tax out and is logged, rather than failing the list or
          saying net
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - an offer and an early switch state the tax they are charged at
        - one that takes something away, charged nothing now, states the rate of its first period
          from the day it takes effect, and no gross
        - an early switch to a retirement’s replacement states the rate of the next period, the
          first it is invoiced for, and no gross
        - an early switch states the rate of the invoice of the next period, on a subscription
          ${calendar}
        - an early switch asks for the period after the one that runs by now, ${when}: ${order}
        - without a subscriber service, ${answer} states no tax
- `packages/nest/tests/an-upgrade-before-the-renewal-costs-what-was-shown.test.js`
    - the tax of a change made once the period is over
        - ${change} is asked for the rest of the period that runs by now
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - a booking states the tax it is charged at
        - the rate decided for the subscriber, and the gross of the one invoice of its first charge
        - without the tenant, or without subscribers, it states neither
- `packages/nest/tests/the-list-of-add-ons-states-the-tax-of-each-confirmation.test.js`
    - each confirmation in the list of add-ons states its tax
        - the early switch states the rate of the booking’s next period, the first it is invoiced
          for, and no gross
        - the period the switch is asked for is the one the journal charges the booking next
        - an offer taken now states the rate of the rest of the booking’s period, which it is
          charged for
        - one that takes something away states the rate of its first period from the day it takes
          effect
        - undoing a cancellation that credits an ending add-on states the rate of the rest of the
          period
        - ${confirmation} is asked for the same period where the renewal is still to come
        - a row that says nothing of a cancellation is read as one without
        - the whole list reads the subscriber once
    - a confirmation first invoiced for the booking’s next period states the rate of that period
        - ${confirmation}, beside a plan billed on the 31st
        - the early switch, beside a plan that moved to another day, ${recorded}
        - the early switch, beside a plan counted in Berlin where the installation counts in UTC
    - where no tax can be stated, the list still answers
        - without a subscriber service, nothing is stated
- `packages/nest/tests/the-tax-of-a-confirmation-is-wired-where-the-platform-is-composed.test.js`
    - the tax of a confirmation, as the platform composes it
        - with contracts, every answer that quotes an amount is given the subscriber service
        - with the tax adapter the file names, the kind and the rate it decides for the tenant’s own
          subscriber
        - without a tax adapter, the file’s rate
    - the list of add-ons, as the platform composes it
        - GET billing/subscription-bundles states the tax of an offer beside a booking
- `packages/ui-vue-tenant/tests/component/a-confirmed-amount-states-its-tax.test.ts`
    - the sentence a tax is said in
        - %o
        - a server that states no tax: the amounts are net, and nothing more
        - in English, with the rate as the reader writes numbers
        - the gross due now where the server names it, and only then
    - booking an add-on
        - says the rate once, and the gross due today
        - under the small business scheme: no rate, no "0 %", no gross
        - from an older server: net, once, and no gross — in English too
    - a newer version of the plan offered
        - says the tax once, and takes it
    - switching before a retirement
        - the question says the tax once
    - undoing the cancellation of an add-on
        - from an older server: beneath the credits it names, the amounts are net, once
        - beneath the credits it names, the rate the server states, once, and undoes it
    - a newer version of an add-on offered
        - says the rate the server states once, and takes it
        - from an older server: net, once, and no rate
    - switching an add-on before its retirement
        - the question says the kind of tax once, and switches
        - from an older server: net, once, and no rate
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - the tax of the price it comes back at
        - under the small business scheme: why no tax is charged, and no "0 %"
        - from a server that states no tax: the amounts are net, and no gross
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - the confirmation says once what tax the change is charged at
        - the rate, and the gross due today, beneath the amounts
        - in German, a reverse charge: who owes the tax, and no gross
        - from a server that states no tax: the amounts are net, and nothing more

<!-- END proof -->

### SC-PRIC-111 — A gross amount due is quoted only where it is the total of its invoice

🔵 _(Superseded on 2026-12-20 by `SC-PRIC-122`.)_ 💰
The preview of a plan change and of an add-on booking and the offer of a newer version of the
plan quote what is due now, and carry its gross amount beside it only where confirming charges it
at once as one invoice of its own: nothing is set off against it, the tax adapter decided the
treatment, and its rate is above zero. That gross is computed by the arithmetic the invoice uses
(`SC-PRIC-065`), and the invoice issued afterwards totals the same to the cent (`SC-PRIC-007`). No
other gross amount due is quoted: the unused rest of an add-on that ends is credited on an invoice
of its own, whose tax is rounded there, and what is charged on a later day is taxed as the
subscriber's record and the rate stand on that day (`SC-PRIC-056`). The tenant's page shows the
gross amount per period of the contract the terms of coming back would conclude only where the
answer names its tax with a rate above zero.

_Source:_ #339

### SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice

🟢 💰 The preview of a plan change and of an add-on booking, the offer of a newer version of the plan,
the terms of coming back (`SC-PRIC-152`) and a checkout offer read while a period charged before
still runs quote what is due now, and carry its gross amount beside it only where confirming charges
it at once as one invoice of its own: nothing it is reduced by stands on another invoice, the tax
adapter decided the treatment, and its rate is above zero. That gross is computed by the arithmetic
the invoice uses (`SC-PRIC-065`), and the invoice issued afterwards totals the same to the cent
(`SC-PRIC-007`). No other gross amount due is quoted: the unused rest of an add-on that ends is
credited on an invoice of its own, whose tax is rounded there, an add-on running on beside an offer
is charged for periods of its own, and what is charged on a later day is taxed as the subscriber's
record and the rate stand on that day (`SC-PRIC-056`). The tenant's page shows the gross amount per
period of the contract the terms of coming back would conclude only where the answer names its tax
with a rate above zero.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-plan-change-ends-the-add-on-it-includes.test.js`
    - a plan change made now states the tax it is charged at
        - the gross it states is the gross of the invoice the change is charged on: 0.50 at 19 % is
          0.60
        - its rate is decided over the period the invoice covers, not a month from today
        - with an add-on credited it states the rate and no gross: the credit is on another invoice
        - a credit on its own is an invoice of its own, negative, with its own rounding and nothing
          to collect: why a change with a credit states no gross
        - a downgrade, which waits for the end of the term, states the rate of its first period and
          no gross
        - an activation onto a plan that goes up is taxed over the window it opens today too, and
          quotes no gross of the difference
- `packages/nest/tests/a-return-names-what-it-sets-off.test.js`
    - the gross a tenant coming back is shown
        - is the gross of the invoice the return is charged on: 32.13 at 19 % is 38.23
        - is not stated where its tax is nothing
        - is not stated where the first invoice asks nothing
        - is not stated by an installation without a tax adapter
- `packages/nest/tests/a-tenant-is-told-the-tax-of-what-it-confirms.test.js`
    - the gross of an amount charged as one invoice
        - is the net plus the tax the invoice computes, rounded once: 11.50 at 19 % is 13.69
        - is not stated where nothing is added, nothing is charged, or no adapter decided
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - an offer and an early switch state the tax they are charged at
        - the gross an offer states is the gross of the invoice taking it is charged on, at the rate
          of the rest of the period: 3.00 at 19 % is 3.57
        - an offer that credits an add-on states the rate and no gross: the credit is on another
          invoice
        - one that takes something away, charged nothing now, states the rate of its first period
          from the day it takes effect, and no gross
        - an early switch to a retirement’s replacement states the rate of the next period, the
          first it is invoiced for, and no gross
- `packages/nest/tests/an-offer-names-what-it-sets-off.test.js`
    - the gross of an offer read inside a period charged
        - is that of the one invoice it makes: 32.13 at 19 % is 38.23
        - is not stated beside an add-on charged for periods of its own
        - is not stated for a contract that begins later
        - is the offer’s own where no period charged runs
- `packages/nest/tests/an-upgrade-before-the-renewal-costs-what-was-shown.test.js`
    - the gross of a change made once the period is over
        - ${change}, ${order}: ${due[1] ?? 'none'} beside ${due[0]}
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - a booking states the tax it is charged at
        - the rate decided for the subscriber, and the gross of the one invoice of its first charge
        - the gross it states is the gross of the invoice its first charge is on: 15.00 at 19 % is
          17.85
        - where it credits an add-on it ends, the rate and no gross
- `packages/ui-vue-tenant/tests/component/a-confirmed-amount-states-its-tax.test.ts`
    - the sentence a tax is said in
        - the gross due now where the server names it, and only then
- `packages/ui-vue-tenant/tests/component/a-return-names-what-it-sets-off.test.ts`
    - before confirming, a tenant coming back inside a period charged reads
        - what is due today without a gross, where the server names none
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - the tax of the price it comes back at
        - under the small business scheme: why no tax is charged, and no "0 %"
        - from a server that states no tax: the amounts are net, and no gross

<!-- END proof -->

### SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms

🟢 💰 Where a tax adapter decides and confirming would write a contract, the answer the tenant reads
first carries, as a blocker, the code and the values that contract would be refused with: the empty
fields of the subscriber's address, or else the tax adapter's refusal of the subscriber as it
stands (`SC-PRIC-069`, `SC-PRIC-070`). The tenant's page keeps the confirmation shut and says it in
the tenant's words — which fields of the billing address to add and where, or that its tax cannot
be worked out yet and whom to ask. A plan change and a plan chosen in onboarding are then refused
as blocked, naming that blocker, like every other reason that blocks them; every other confirmation
is refused with the blocker's own code. An adapter that fails is not read as a refusal
(`SC-PRIC-070`): the answer fails with it rather than saying that the amounts are net. Only the
terms that ride on the tenant's usage and on its list of add-ons leave the tax out and log the
failure, so that both stay readable.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-plan-change-ends-the-add-on-it-includes.test.js`
    - a plan change made now states the tax it is charged at
        - a subscriber the adapter cannot treat: the refusal the contract would meet is a blocker,
          before confirming
        - a subscriber whose invoice address has gaps: the refusal the contract would meet is a
          blocker, before confirming
        - for a subscriber ${subscriber}, the change itself is refused with the blocker the preview
          named, before anything is written
        - for a subscriber ${subscriber}, a plan chosen in onboarding is refused with the blocker
          the preview named, before anything is written
        - in a trial, a plan chosen in onboarding that does not go up is set for a subscriber
          ${subscriber}: the activation writes no contract
        - in a trial, which ends in no contract, the refusal is stated and blocks nothing
        - an adapter that fails, rather than refuses, fails the preview: it never says net alone
- `packages/nest/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - the tax a tenant coming back is told
        - for a subscriber ${subscriber}, the refusal its contract would meet is a blocker, not a
          refused preview
- `packages/nest/tests/a-tenant-is-told-the-tax-of-what-it-confirms.test.js`
    - the tax a tenant is told, where a tax adapter decides
        - an adapter that fails, rather than refuses, fails the answer
    - the taxes of amounts a page lists side by side
        - an adapter that fails leaves the tax out and is logged, rather than failing the list or
          saying net
- `packages/nest/tests/a-version-switch-ends-the-add-on-it-includes.test.js`
    - an offer and an early switch state the tax they are charged at
        - for a subscriber ${subscriber}, ${answer} names the refusal its contract would meet
        - an offer taken now in a trial ends in no contract: the refusal is stated and blocks
          nothing
        - an adapter that fails, rather than refuses, fails the offer: it never says net alone
        - an adapter that fails leaves the early switch without its tax, so the usage it rides on
          stays readable
- `packages/nest/tests/subscription-bundle-preview.test.js`
    - a booking states the tax it is charged at
        - a subscriber the adapter cannot treat: the refusal its contract would meet is a blocker
        - in a trial, or wherever the booking writes no contract, the refusal blocks nothing
- `packages/nest/tests/the-list-of-add-ons-states-the-tax-of-each-confirmation.test.js`
    - a confirmation that ends in a contract names the refusal it would meet
        - for a subscriber ${subscriber}: the switch, the offer and the undoing
        - an offer taken now in a trial ends in no contract: the refusal is stated and blocks
          nothing
        - in a trial with a contract concluded that has not begun, both an offer and the undoing end
          in it: the refusal blocks them
        - each tenant reads the tax of its own subscriber, never another’s
    - where no tax can be stated, the list still answers
        - an adapter that fails leaves each confirmation without its tax, and logs it
- `packages/ui-vue-tenant/tests/component/a-blocker-names-what-the-tenant-adds.test.ts`
    - an address with gaps
        - names the empty fields as the billing details card does, and where to add them
        - in English
        - a field the card does not know is named by what the server sent, not left out
        - without the fields it names, the catalogue says it
        - a write refused with it reads the same
    - a case the tax adapter cannot work out
        - reads as the billing details card says it, without the adapter
        - in English
- `packages/ui-vue-tenant/tests/component/a-confirmed-amount-states-its-tax.test.ts`
    - booking an add-on
        - refused by the tax adapter: says why as the billing details card does
    - a newer version of the plan offered
        - with the billing address incomplete: says why, and the switch stays shut
    - switching before a retirement
        - refused for the tax of the subscriber: says why, and the confirmation stays shut
    - undoing the cancellation of an add-on
        - refused for the tax of the subscriber: says why, and the confirmation stays shut
        - refused where it credits nothing too: the contract it renews would be
    - a newer version of an add-on offered
        - refused for the tax of the subscriber: says why, and the switch stays shut
    - switching an add-on before its retirement
        - refused for the tax of the subscriber: says why, and the confirmation stays shut
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - before confirming, the tenant reads what it comes back on
        - an invoice address with gaps: the fields by their names, and where to add them

<!-- END proof -->

### SC-PRIC-071 — A VAT number the operator corrects or checks is checked, and every outcome kept

🟢 💰 Where a tax adapter decides, a VAT identification number a correction gives the subscriber is
checked with the service the adapter names as soon as the subscriber holds it, and the operator can
check the number held again at any time, without the second factor. A completed check is kept with
its date and the service's confirmation, valid or not; the number counts as validated only on a
valid answer, and only for the number it checked. A check that does not complete keeps nothing and
says why: the correction stands, and the number is as validated as it was — never validated on a
number not checked (`SC-PRIC-040`). Without an adapter a number is corrected and not checked, and a
check is refused as unavailable. This is the part of `SC-PRIC-040` and `SC-PRIC-043` the corrections
hold.

_Source:_ #331 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-corrected-vat-id-is-checked-and-recorded.test.js`
    - a correction that gives the subscriber another VAT number
        - has the number checked once it holds it: a valid answer counts, and the next contract may
          follow
        - keeps the correction where the number is found invalid: the check is recorded, and nothing
          is validated
        - keeps the correction where the check does not complete: nothing is recorded, and why is
          said
        - checks the number it wrote where another correction ${what} before the check
        - a valid check of the number replaced does not count for the new one
    - a correction that checks nothing
        - ${what}: the service is not asked
        - the correction alone: written, and the service is asked only when its number is checked
        - where no tax adapter decides: the number is corrected, and nothing is checked
    - checking the number held, again
        - records a valid answer, which then counts
        - records an invalid answer, which a later valid one replaces
        - kept, and not counting, where the number was corrected while the service answered
        - says why where it does not complete, and leaves an earlier valid check counting
        - is refused for a subscriber without a number, and the service is not asked
        - is refused where no tax adapter names a service to check with
        - is refused for a tenant without a subscriber
- `packages/nest/tests/an-operator-corrects-a-subscriber-in-the-administration.test.js`
    - the operator corrects a subscriber's legal identity
        - a VAT number it gives is checked right after, and a valid answer releases the next
          contract
    - the operator checks the VAT number held, again
        - the answer is recorded, counts for the number, and is audited
        - an answer that did not come is said, and the earlier valid check still counts
        - a subscriber without a number has none to check
        - without a tax adapter there is no service to check with
- `packages/ui-vue/tests/component/an-operator-corrects-the-subscriber.test.ts`
    - the operator corrects the subscriber in its record
        - a check is asked without the second factor
- `packages/ui-vue/tests/use-subscriber-corrections.test.js`
    - useSubscriberCorrections
        - after a correction, the service's answer — ${found} — is announced as such, the correction
          beneath it
        - a check needs no second factor, announces what the service found, and reads again

<!-- END proof -->

### SC-PRIC-072 — Invoice numbers run without gaps in one range per issuer, restarting each year

🟢 💰 An invoice number is `<prefix>-<year>-<sequence>`, such as `AHP-2026-000123`: the prefix
`config/saas.yaml` names under `invoicing`, the year of the issue date in the installation's time
zone (`SC-PRIC-045`), and the sequence, which starts at 1 again on 1 January and is written with six
digits at least. The number is drawn in the transaction that writes the invoice, so an invoice that
fails to be written leaves no gap, and two issued at the same moment take two numbers one after the
other; and it is drawn only after the tax adapter has accepted the invoice's content
(`SC-PRIC-027`), so a refusal leaves no number behind. An installation is the range of exactly one
issuer, and an issuer keeps one range: a second application of the same issuer is not supported.
The law asks for a unique, sequential number; the gapless range spares an audit the question of a
missing one.

_Source:_ #332 · #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-is-drawn-up-from-its-charges.test.js`
    - an invoice number
        - is the prefix, the year and the sequence in six digits at least
        - has no sequence below 1, and no fraction of one
        - takes the prefix the invoice is drawn up with
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - the days and the number of an invoice
        - are counted in the installation’s zone: issued at 00:30 on 1 January in Berlin it is the
          new year’s first
        - fall due the payment term the file names after the issue date
        - carry the prefix the file names
- `packages/nest/tests/invoices-start-only-as-configured.test.js`
    - the range of one issuer
        - needs the record of the applied settings, without which another legal entity could take it
          over

<!-- END proof -->

### SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it

🔵 _(Superseded on 2026-12-24 by `SC-PRIC-142`.)_ 💰 Each plan line and each booking the withdrawal
reached is reduced by the amount named for its plan or add-on in its rhythm, for the days without
the feature, pro rata within a period and never below nothing. Where the date falls inside a period
already charged, the rest of that period from the date is credited. The reduction is written into
the contract as a generated discount line — at the announcement, or into the next contract written
for another reason — and it stays with the line it reached: across a move to another version of the
same plan or add-on that still grants the feature, and not past a change of plan or rhythm the
subscriber makes, which ends it from the new plan's first period. What is concluded after the
announcement is not reduced (`SC-CAT-018`).

_Source:_ #357

### SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs

🟢 💰 A customer pays nothing for its plan, moves up on the 16th to one at 50 a month, and pays 25.00
for that month of 30 days. A feature is missing from the 5th, and the operator named 10 a month for
it. The days to the 15th cost nothing, so nothing comes off them; the 15 days from the 16th take
5.00 off, and the month costs 20.00.

Each plan line and each booking a withdrawal reached is reduced by the amount named for its plan or
add-on in its rhythm. Off each day without the feature comes that day's share of the amount, and
never more than the day costs: what is charged for a period counts for its days alike, and what a
change inside it adds for the days from that change on, after the other discounts, and after what
earlier reductions took off the same day. A day with every feature is not reduced for another one's.
The days are added exactly and rounded once, to the cent.

Where the date falls inside a period already charged, the rest of that period from the date is
credited. Where a day comes to cost more or less, or where the feature is missing for more or fewer
days, the next run moves the reduction to what the days take then, by an entry of its own; an
invoice already issued stays as it is.

The reduction is written into the contract as a generated discount line — at the announcement, or
into the next contract written for another reason —, which counts the same days by the same rule
(`SC-PRIC-141`). It stays with the line it reached: across a move to another version of the same
plan or add-on that still grants the feature, and not past a change of plan or rhythm the subscriber
makes, which ends it from the new plan's first period. What is concluded after the announcement is
not reduced (`SC-CAT-018`).

_Source:_ #339 (decided 2026-12-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-totals-what-its-period-costs.test.js`
    - a reduction beside the discounts of the contract in force
        - ${what}: the month costs ${costs}
        - is on its line what it takes off, and in its mark what was named
- `packages/nest/tests/a-month-counts-to-where-it-ended.test.js`
    - April reduced for two features, one coming back, its invoice cancelled in part on the 8th
        - ${what}: April asks nothing on any day from then on, and never less
- `packages/nest/tests/a-period-is-set-off-once.test.js`
    - an upgrade into a year sets off a month a withdrawal reduced as it quotes it
        - November’s invoice cancelled as well › ${name}, in the preview and the account
    - a return sets off a month a withdrawal reduced as the return leaves it
        - reduced in full and owed at nothing: the return costs 59, and nothing else
        - reduced in full and owed at 29: 29 × 17/31 given back and set off, 59 in all
- `packages/nest/tests/a-reduction-is-written-into-the-contract.test.js`
    - the reductions of a withdrawal
        - are written into a successor of the contract in force, which keeps everything else
        - are written once
        - count in a trial for the days missing in the first period paid for
        - reduce a line no further than its price
        - keep the amount named for the periods to come, though the line takes off no more than its
          price
        - reduce only the lines the subscription was told of, as it was told of them
        - reduce the line a change scheduled before the announcement brings, once its contract is
          written
        - write nothing for a withdrawal lifted before its date
        - wait for a contract where none is in force
        - go into a contract a later change writes, where none records them yet
- `packages/nest/tests/a-reduction-takes-no-day-below-its-price.test.js`
    - a reduction in a month that grows dearer inside it
        - ${what}; ${run}: ${reduced} off, ${asked} to pay
        - a year that grows dearer after 200 days
    - a reduction of an add-on that moves to a dearer version inside its month
        - free to the 15th, the feature missing from the 5th: 6 off the 15 added
        - at 5 to the 15th, missing all month: nothing left of 2.50, and 6 off the 15 after it
    - a free month at 50 a month from the 16th, reduced by 10 from the 5th
        - the feature back on the 21st: ten of the 15 days it was reduced for go back
        - the feature back on the 14th, before the month costs anything: no reduction
        - ended at once on the 21st: five days at 1.67 each, less the share
        - the charge for the 16th on not owed after all: those days cost nothing again
    - a contract with two features missing from one plan
        - ${what}: ${total}, in the contract and in the account
    - a month without two features, its invoice cancelled in part
        - from the 5th and from the 10th, at half the price: every day without one costs nothing
        - each credited to the half cent: never below nothing
    - two reductions that share the whole of a month
        - ${what}: a second run at the same moment writes nothing, nor does a later one
        - of a free month, dearer from the 15th on: nothing is written twice
- `packages/nest/tests/a-return-is-not-reduced-for-an-earlier-withdrawal.test.js`
    - a return beside a feature withdrawn before it
        - ${cycle}, ${what}: ${price}
    - a return after a contract that ended as it began
        - ${what}, ${cycle}: ${price}
    - a return after a trial that ended without a contract is not reduced either: 59
    - a return is not reduced for a feature withdrawn between the end and it, shown or concluded: 59
    - a tenant told in its trial is reduced by the contract it is converted with, whatever ended
      before: 54
    - a return whose first contract is written later
        - a feature withdrawn ${when} ${reduced.length ? 'reduces' : 'does not reduce'} it
    - a feature withdrawn once the tenant is back
        - ${cycle}: reduces its plan, beside one withdrawn before that does not: ${price - net}
- `packages/nest/tests/a-withdrawn-feature-is-charged-less.test.js`
    - a period charged before the withdrawal takes effect
        - is credited from its date for the rest of the period, and not before the date
    - a period charged while the feature is withdrawn
        - is reduced with its charge, and the next one is not once the feature is back
        - is reduced in advance for the days from a date that falls inside it
        - is reduced pro rata where the return is known when it is charged
        - is reduced by its share where the end of the add-on cuts it short
        - is never taken below nothing
    - two withdrawals of one line
        - each take off their own days, up to what those days cost
        - take off no more than their days cost where another discount lowers the period
        - never take more together than their days cost, and the other gains what one gives back
        - give the other nothing of the days one returns before they have returned
        - never take more together than the period costs before one returns, where the other holds
          nothing yet
        - never take more together than the period costs where one begins after the other
    - the line a reduction stays with
        - is the plan in its rhythm on any version that grants the feature
        - and not a version that no longer grants it
        - and not another plan the subscriber changed to
    - a reduction no contract records yet
        - is written into the contract before the period is charged
        - is asked for only where the subscription was told of a withdrawal
        - leaves the rest charged where writing it fails
    - a period whose invoice was cancelled
        - the reduction does not grow into the discount the cancellation took back
    - a reduction on an invoice cancelled in part keeps the amount named for its days
        - reduced by 10 and owed at 29: the 10 stays, April asks 19, and no run moves it
        - reduced by 10 and owed at nothing: the reduction falls to nothing with it
        - reduced by 49 and owed at 29: the reduction falls to the 29 left, never below nothing
    - a period cancelled in part before its reduction is credited
        - name
    - a reduction credited on an invoice of its own, after the period’s invoice is cancelled
        - owed at nothing: the next run takes the 5 back, and April asks nothing
        - owed at 29: the 5 stays, 24 in all
        - owed at 8: the days cost 4 of it, and the next run takes back 1
        - ended at once on the 20th, then owed at nothing: what is left of the reduction goes back
          too
    - ending at once on the 16th, April’s invoice cancelled in part
        - reduced by 10, owed at 29: 5 of the reduction given back, 14.50 credited, 9.50 asked
        - reduced in full, owed at 29: the 14.50 the reduction held for the rest goes back, and
          nothing is asked
        - reduced in full, owed at nothing: nothing is given back or credited
        - owed at 29 first, then reduced from the 10th and credited by no run: the six days at 29,
          8.70 asked
        - owed at nothing first, then reduced from the 10th: nothing is credited
    - a reduction held to what its period costs grows each time the period comes to cost more
        - 60 a month named on April at 49, upgraded on the 11th to 59 and on the 21st to 69: it
          grows to each, and April asks what its last ten days cost beyond the 60
        - credited 24.50 from the 16th, cut to 4 by a cancellation to 8, then upgraded to 99 on the
          20th: it grows back with what April costs

<!-- END proof -->

### SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back

🟢 💰 Where the days without the feature turn out fewer than a period was reduced for — the withdrawal
is lifted, or the line stops running before the period ends — the journal takes back the reduction
for the days it no longer covers, under its own origin `reductionTakenBack` rather than as a
correction.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-month-counts-to-where-it-ended.test.js`
    - April charged with a reduction from the 20th, owed at 15, and a year from the 10th
        - reduced by ${reducedBy}; cancelled first: the 10.50 left are quoted and set off at once
        - reduced by ${reducedBy}; the year first comes to the same
- `packages/nest/tests/a-paid-period-is-read-as-it-was-billed.test.js`
    - a period of an add-on paid before its plan changed
        - ${what}: it costs ${costs} before and after
    - a month of an add-on, once its plan went over to a year inside it
        - gives back a feature that returns by the days of the month
        - is credited its rest by the days of the month where DMS ends at once
- `packages/nest/tests/a-reduction-takes-no-day-below-its-price.test.js`
    - a free month at 50 a month from the 16th, reduced by 10 from the 5th
        - the feature back on the 21st: ten of the 15 days it was reduced for go back
        - the feature back on the 14th, before the month costs anything: no reduction
        - ended at once on the 21st: five days at 1.67 each, less the share
        - the charge for the 16th on not owed after all: those days cost nothing again
- `packages/nest/tests/a-withdrawn-feature-is-charged-less.test.js`
    - a reduction granted for days the feature turned out to be there
        - is taken back from the day it returned, on that day
        - takes nothing back where the withdrawal was lifted before its date
        - ends with a change into a longer rhythm, which credits the rest of the period
    - a reduction on an invoice cancelled in part, the feature back on the 16th
        - reduced by 10, owed at 29: half of the 10 is taken back, 24 in all
        - reduced by 49, owed at 29: the 15 days without it keep 14.50, at what they cost
    - a reduction whose feature returns on 25 April, April’s invoice cancelled before that day
        - credited knowing the return, owed at nothing: the 24.50 go back at once, and nothing on
          the 25th
        - credited knowing the return, owed at 29: the 10 its 15 days no longer cost go back at once
        - charged with April knowing the return on the 21st, owed at 29: what its 20 days no longer
          cost goes back at once
        - credited before the return was recorded, owed at 29: what even its 21 days no longer cost
          goes back at once, the rest on the 25th
        - credited before the return was recorded, owed at nothing: all of it goes back at once
        - credited before the return was recorded, owed at 29, and brought up to date only after the
          return: both in one run
        - cancelled only after the return, to 29 and then to nothing: the days went back on the
          25th, each cancellation takes back what it leaves uncovered
        - credited ${when}, owed at 29: what goes back at once is ${atOnce}, and the 25th takes back
          what only a credit made before that record held
    - a reduction lifted from its own first day, April’s invoice cancelled before
        - charged with April for 21 days, owed at 29, lifted from the 10th: what 29 no longer covers
          and the days it kept both go back on the 10th, each an entry of its own

<!-- END proof -->

### SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged

🟢 💰 A subscription ended at once (`SC-CANC-024`) is credited the unused rest of every period already
charged — its plan's and every add-on's — and a booking ended at once (`SC-BUN-062`) its own, each
net of the reduction for those days. The credit is shown before the end is confirmed and written to
the subscriber's account once; SaaSiCat starts no payment, and the operator pays it out.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-month-counts-to-where-it-ended.test.js`
    - an add-on that ended with the plan on 12 April, and the plan ended once more on the 20th
        - keeps the 3.67 of its eleven days, and the second end credits the plan alone
- `packages/nest/tests/a-new-discount-beside-a-running-code-comes-off.test.js`
    - what follows from the month it comes off in
        - an end at once credits the rest of what was paid, not of what it cost
- `packages/nest/tests/a-tenant-acts-while-their-change-is-due.test.js`
    - an end at once while a change is due
        - where ${why}, the subscription ends all the same, and nothing uncharged is credited
        - where the change was due inside a month already charged, the period the run opens after
          the end is credited from the end as well
- `packages/nest/tests/a-withdrawn-feature-is-charged-less.test.js`
    - ending at once while the feature is withdrawn
        - shows first what it then credits: ${name}
        - credits the unused rest of the plan and of every add-on, net of the reduction
        - credits no more than the period cost, however the rest and the reduction round
        - credits no more than a longer rhythm's period cost, whatever the period it replaced gave
          back
        - credits the rest of a booking that ends at once alone, and its reduction
        - shows first the credit it then writes, and writes nothing to show it
        - credits nothing for an end the account was not told was at once
        - credits nothing where the end recorded is not the one the notice names
        - writes each entry once however often the account is brought up to date
    - ending at once on the 16th, April’s invoice cancelled in part
        - reduced by 10, owed at 29: 5 of the reduction given back, 14.50 credited, 9.50 asked
        - reduced in full, owed at 29: the 14.50 the reduction held for the rest goes back, and
          nothing is asked
        - reduced in full, owed at nothing: nothing is given back or credited
        - owed at 29 first, then reduced from the 10th and credited by no run: the six days at 29,
          8.70 asked
        - owed at nothing first, then reduced from the 10th: nothing is credited
- `packages/nest/tests/an-end-leaves-the-contract-of-the-activation-to-be-written.test.js`
    - the question before the end at once, and its answer
        - ${what}: names no credit and no amount, but since when the time is open
        - one activated at the very moment of the end leaves nothing open
- `packages/nest/tests/the-time-since-a-retirements-date-is-charged-where-no-move-came.test.js`
    - a change of the tenant’s own is due before the move, and a run still makes it
        - the tenant ends the subscription at once beside a change ${what}: credited as shown

<!-- END proof -->

### SC-PRIC-097 — Every charge is invoiced once, and a tenant sees every invoice of its subscriber

🟢 💰 Charges are invoiced when they arise: the charges a billing
period opens with together, and a charge that arises later in the period, such as a bundle booked
mid-period (`SC-BUN-003`) or the difference of an immediate upgrade (`SC-CHG-020`), on an invoice of
its own rather than added to one already issued. A counter-entry is the exception: the cancellation
that wrote it invoices it, on that invoice's replacement where the charge it corrects is still owed
in part, and on no invoice where that charge is owed no more, as the charge then stands on none
either (`SC-PRIC-143`); the invoice run never invoices one. A billing period whose charges are all
zero is the other: it issues no invoice (`SC-PRIC-048`). Once means on one invoice that stands: a
cancelled invoice and the replacement that follows it (`SC-PRIC-143`) are not two. Each charge
carries its period (`SC-AUD-011`). An invoice holds only the charges of the tenant it was issued
for; a tenant's users see the invoices of their subscriber, an earlier tenant's joined into it
included (`SC-ADM-027`, `SC-SEC-022`).

_Source:_ #276 · #334 · #336 (decided 2026-11-01) · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-is-drawn-up-from-its-charges.test.js`
    - the charges one invoice issues
        - are those booked at the same moment under the same contract
        - come the oldest first, whatever order the journal hands them in
        - issue nothing where all of them are zero
        - keep a zero beside an amount, and a discount that brings the total to zero
- `packages/nest/tests/a-tenant-reads-its-invoices.test.js`
    - a tenant's invoices
        - are its subscriber’s, the newest first, each as the list shows it
        - name one issued in a test operation as one, and one issued live as live
        - include those of an earlier tenant joined into the subscriber, read past the tenant policy
        - come fifty a page, the next after the last of the one before
        - after an invoice the subscriber does not have, are none rather than the first page again
        - of a tenant without a subscriber are none
        - say which document is not archived yet, and list it all the same
- `packages/nest/tests/an-invoice-is-issued.test.js`
    - an invoice is issued for the charges booked together
        - the opening of a period is one invoice, its lines in the contract’s order
        - a charge that arises later in the period is an invoice of its own, numbered after
        - groups waiting from earlier are issued oldest first, so their numbers follow the charges
        - a second run issues nothing the first one issued
        - a charge another instance invoiced first is passed over, neither issued nor failed
        - a failure of one invoice holds up none of the others, and the next run issues it

<!-- END proof -->

### SC-PRIC-145 — No plan period is charged while the contract names another plan version or rhythm

🟢 💰 A tenant on Standard at 49 a month moves to the year at 490, and no contract says so. The
contract in force still prices months, so the year opened would find no price in it and be charged
nothing. Instead the journal writes the contract that is missing, and the tenant is asked for 490 —
less what is left of a month already paid.

That holds wherever the contract in force names another plan version than the one the subscription
is bound to, or another rhythm than the one it is billed in: an activation whose contract the store
failed to write after it (`SC-CHG-027`), or a flow of the application's own that changes either and
writes no contract. No plan period is charged until a contract names both, so the tenant is not
charged the plan they left either. The journal writes that contract itself the next time it brings
the account up to date — taking effect when the window the change opened began, where that came after
the contract in force, and at that moment otherwise — and where it is refused, the next call tries
again.

Where it stops: a plan line that names no version is held against the rhythm alone. A subscription
bound to no version, and a contract without a plan line, give nothing to compare and hold nothing
back. A trial, which is charged nothing, gets no contract written. An installation whose journal
cannot write a contract leaves the period uncharged until its application has written one.

_Source:_ #339 (decided 2026-12-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-account-writes-only-what-is-missing-under-the-lock.test.js`
    - a run beside a change of the plan writes no contract over the one of the change
        - ${what}, ${run}
        - it charges the period the change opened in that very run
        - nor where the change took effect a moment after the run began: the next run charges it
        - nor does a run that began before the change and reads the account after it
        - nor where the change that was due is made before the lock is taken: the time before it is
          over
        - nor where a run made the change that was due meanwhile: the account is charged up to now
- `packages/nest/tests/the-journal-waits-for-the-contract-of-the-version-bound.test.js`
    - a plan period under a contract naming another version than the one bound
        - is not charged
        - is charged once the contract in force names the version bound
        - is charged where the contract’s plan line names no version: there is nothing to compare
        - waits for a contract naming the version bound that takes effect a moment after now
        - is charged where that contract takes effect at the very moment
    - the contract the journal writes for the version bound
        - takes effect then also where the renewal comes months late, for it charges before it moves
          the window
        - takes effect when the window the change opened began, and its period is charged at its
          price
        - takes effect now where the window began before the contract in force
        - is tried again by the next call where it is refused, and nothing is charged meanwhile
        - is not written in a trial, which commits to no period
    - a rhythm changed without its contract, on the version bound
        - into a year: the journal writes the contract, once, and charges the year
        - into a year opened inside a month paid: less the rest of the month
        - into months: each month at its price
        - nothing is charged while no contract names the rhythm
        - a contract that names version and rhythm is left as it is

<!-- END proof -->

### SC-PRIC-146 — The period a scheduled plan change opens is charged as the run makes the change

🔵 _(Superseded on 2026-12-25 by `SC-PRIC-147`.)_ 💰 Once the run has made a plan change on its date
(`SC-CHG-037`), the period the change opens is charged at the new price from the moment it takes
effect (`SC-CHG-028`), so its invoice follows then and not with the next renewal. Where that charge
cannot be written, the change stands and is charged by the next call that brings the account up to
date.

Where it stops: an application whose renewal job opens and charges the next period before the run has
made a change due at that very moment charges it at the price of the plan the tenant leaves, and the
period the change then opens at the same moment is not charged beside it. The run that makes
scheduled changes comes before the renewal; a change that stays due past a renewal, because its
contract is refused, runs into this either way.

_Source:_ #339

### SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first

🔵 _(Superseded on 2026-12-28 by `SC-PRIC-155`.)_ 💰 A tenant who was shown that Standard at 49 a
month replaces Business at 99 on 1 December pays 49 from that day, whether the application renews
the period before the platform makes the change or after it, and however late the change is made.
While a change is due and not made, the account charges nothing from its date on. The run that makes
it then charges each period since the date once, at the new price: made on 5 January, it charges
December and January at 49 each. An add-on the new plan includes costs nothing from the date, and
one that runs on costs what it costs beside the new plan. The server log says at each attempt to
charge which tenant's account waits and since when; why the change was not made is in the audit log
(`SC-CHG-037`).

Where that charge cannot be written, the change stands and is charged by the next call that brings
the account up to date.

Where it stops:

- The account waits as long as the change stays due. One that is refused at every run leaves its
  tenant uncharged, add-ons included, until somebody removes the cause; the run that makes it then
  charges all of it.
- An installation that does not say which changes are due (`pendingPlanQueryPort`) makes none, and
  its account waits for none.
- A tenant that never had a contract was charged nothing before. Where a change made late writes its
  first contract, that contract begins on the date, and the account with the period that runs as the
  change is made, or with the last one where the subscription has ended. The periods between the
  date and that one are not charged.
- A period from before the date that the renewal job skipped is charged as `SC-PRIC-153` says.
- Before a change made at once, the account is brought up to that moment and waits for nothing: that
  is what the tenant owes on the plan they leave.
- An add-on booked between the date and a late run costs for its first period what the tenant was
  shown as they booked it, beside the plan before.
- An add-on that moves to a newer version between the date and a late run is charged at its price
  beside the plan before for each period from that date until it moved.
- Where the change moves the billing day, the add-ons' months are shortened to the new day. Which
  month that is depends on which job came first, and with it, by a few days' share, what the add-on
  costs. No day is charged twice or left out.
- A change of rhythm alone that is made only after the version of the plan was retired is charged at
  the price of the version bound by then.
- A promo code counts in the rhythm of the first contract that names it. Redeemed while the plan ran
  by the month, and named by a contract written before a late change into the year is made, it is
  taken off by the month.

_Source:_ #339 (decided 2026-12-25)

### SC-PRIC-157 — The account writes a contract only for what is missing under the lock

🟢 💰 A tenant takes a newer plan version while a run brings the account up to date. The run read the
old version, and must not write a contract over the one the change has just written: a second
confirmation would go out, and a price held until a date could be lost. So what the account finds
missing is read again under the lock on the subscription and written there, or not at all, and the
account is charged from what stands then.

A run that finds the contract in force naming what runs takes no lock. One that finds something
missing writes one contract for it, whichever other run, booking or change comes beside it: where
the contract turns out to name it already, nothing is written, and where the subscription, its
add-ons or its contracts moved before the lock was held, what is missing is read again. Where they
move at each of `BOOKING_ATTEMPTS` looks, or the contract to be succeeded has ended by then, nothing
is written, and the next run looks again. Neither is logged as an error.

Where it stops: a `SubscriberChargeService` an application builds itself without the `BookingLock`
writes no contract that is missing, and charges no plan period one is missing for (`SC-PRIC-145`).
A contract in force that is written again after an add-on moved on its date, or for what a feature
withdrawal reduces, is written as it was read, without that lock.

_Source:_ #339 (decided 2026-12-29)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-account-beside-a-change.integration.test.js`
    - the contract the account finds missing, against PostgreSQL
        - two runs at once: the second waits, and one contract is written
        - a run first: a change into the year waits, is refused once, and made again succeeds its
          contract
        - no run came: a change writes it first and is refused once, without waiting for itself
        - ${way} while a run reads the account: the contract of the change stands alone
        - ${way} while a run of a moment later reads it: likewise
- `packages/adapter-prisma/tests/integration/an-account-beside-a-change.integration.test.js`
    - the contract the account finds missing, against PostgreSQL
        - two runs at once: the second waits, and one contract is written
        - a run first: a change into the year waits, is refused once, and made again succeeds its
          contract
        - no run came: a change writes it first and is refused once, without waiting for itself
        - ${way} while a run reads the account: the contract of the change stands alone
        - ${way} while a run of a moment later reads it: likewise
- `packages/nest/tests/the-account-writes-only-what-is-missing-under-the-lock.test.js`
    - a run beside a change of the plan writes no contract over the one of the change
        - ${what}, ${run}
        - it charges the period the change opened in that very run
        - nor where the change took effect a moment after the run began: the next run charges it
        - nor does a run that began before the change and reads the account after it
        - nor where the change that was due is made before the lock is taken: the time before it is
          over
        - nor where a run made the change that was due meanwhile: the account is charged up to now
    - a contract that is missing is written once
        - from before the date of a change its subscriber withdraws meanwhile, so no period is lost
        - how
        - with an add-on booked before the lock is taken, which it names too
        - where the store fails nothing of it stands, and the next run writes it
    - where nothing is written
        - a contract that names what runs has no lock taken
        - an account that moves before each of three locks waits for the next run, and nothing is an
          error
        - a subscription that ends before the lock is taken gets no contract
        - nor does one whose contract ran out before the lock is taken: none is concluded for the
          subscriber
        - nor one bound to a version that cannot be read: its contract would name the one on sale
    - a change of the plan whose tenant misses a contract
        - is refused once, since the account wrote the contract first, and made when it is asked for
          again

<!-- END proof -->

### SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first

🟢 💰 A tenant who was shown that Standard at 49 a month replaces Business at 99 on 1 December pays
49 from that day, whether the application renews the period before the platform makes the change or
after it, and however late the change is made. While a change is due and not made, the account
charges nothing from its date on. The run that makes it then charges each period since the date
once, at the new price: made on 5 January, it charges December and January at 49 each. An add-on the
new plan includes costs nothing from the date, and one that runs on costs what it costs beside the
new plan. The server log says at each attempt to charge which tenant's account waits and since when;
why the change was not made is in the audit log (`SC-CHG-037`).

Where that charge cannot be written, the change stands and is charged by the next call that brings
the account up to date.

Where it stops:

- The account waits as long as the change stays due. One that is refused at every run leaves its
  tenant uncharged, add-ons included, until somebody removes the cause; the run that makes it then
  charges all of it.
- An installation that does not say which changes are due (`pendingPlanQueryPort`) makes none, and
  its account waits for none.
- A period in which the tenant was under no contract at any moment is not charged, unless the change
  took effect in that very gap (`SC-CHG-040`).
- A tenant that never had a contract was charged nothing before. Where a change made late writes its
  first contract, that contract begins on the date, and the account with the period that runs as the
  change is made, or with the last one where the subscription has ended. The periods between the
  date and that one are not charged.
- A period from before the date that the renewal job skipped is charged as `SC-PRIC-153` says.
- Before a change made at once, the account is brought up to that moment and waits for nothing: that
  is what the tenant owes on the plan they leave.
- An add-on booked between the date and a late run costs for its first period what the tenant was
  shown as they booked it, beside the plan before.
- An add-on the tenant moves to a newer version themselves between the date and a late run is
  charged at its price beside the plan before for each period from that date until it moved. One the
  platform moves waits for the change (`SC-CHG-055`).
- Where the change moves the billing day, the add-ons' months are shortened to the new day. Which
  month that is depends on which job came first, and with it, by a few days' share, what the add-on
  costs. No day is charged twice or left out.
- A change of rhythm alone that is made only after the version of the plan was retired is charged at
  the price of the version bound by then.
- A promo code counts in the rhythm of the first contract that names it. Redeemed while the plan ran
  by the month, and named by a contract written before a late change into the year is made, it is
  taken off by the month.

_Source:_ #339 (decided 2026-12-25 and 2026-12-28)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - the renewal first: the account waits, and the run charges the month at the price shown
        - a run the database refused, and the next five weeks late: every month since is charged at
          the price shown
- `packages/adapter-prisma/tests/integration/a-due-change-made-late.integration.test.js`
    - a scheduled plan change made after its date, against PostgreSQL
        - the renewal first: the account waits, and the run charges the month at the price shown
        - a run the database refused, and the next five weeks late: every month since is charged at
          the price shown
- `packages/nest/tests/a-contract-that-ends-after-the-date-costs-the-same-late.test.js`
    - a step made late, whose tenant lost their contract after its date
        - ${due}, whose contract ${gap}: made ${made}
        - an add-on ${what} costs ${december} for December: ${due}
        - two gaps after the date, the month between the contracts alone is free: ${due}
        - its confirmation names 1 December, the day the price holds from: ${due}
        - a change that took effect in a gap charges that one, and none after the next contract:
          made ${made}
- `packages/nest/tests/a-due-change-is-made-where-a-run-is-wired.test.js`
    - started through the platform module without it
        - there is no run, and the start says once what that means and what to pass
    - the account reached through the platform module
        - waits for a due change where a run makes it
        - waits for none where nothing makes it
- `packages/nest/tests/a-late-contract-prices-from-the-date-it-names.test.js`
    - which contract prices a period where one says it prices from before it began
        - ${what}: February ${february}, March ${march}
    - the plan a charged period is said to be of
        - it is the one of the change made late, not of a contract written in between: ${name}
- `packages/nest/tests/a-late-renewal-charges-every-period.test.js`
    - a scheduled change comes due while the renewal is behind
        - ${when}: ${JSON.stringify(charged)}
        - ${first} before the change is made: the add-on it ends has cost its last month, once
        - a year no renewal opened is charged before the change into months closes it
        - where no run makes scheduled changes, the account waits for none and charges nothing ahead
          of the renewal
- `packages/nest/tests/a-late-run-writes-what-a-daily-run-wrote.test.js`
    - a plan change due before the end that no run has made yet: the months before its date, and
      none from it on
- `packages/nest/tests/a-retirements-move-waits-for-a-change-scheduled-before-it.test.js`
    - a change of rhythm due before the move, and neither made
        - the run of the moves comes first: it leaves the move, which is no failure, to the run
          after the change
        - the change fails past the date of the move, and succeeds then
        - the subscription ended in between: the move follows the change after the end
- `packages/nest/tests/a-scheduled-change-is-charged-when-it-is-made.test.js`
    - the run charges the change it makes
        - its first period is on the account at the new price once the change is made, and no period
          of the old one beside it
        - made two days late, the period is charged from the day the change was scheduled for, and
          by the next call no second time
        - a change of rhythm is charged the year it opens
        - a journal that fails then does not undo the change, and the next call charges it
        - a change whose contract could not be written is charged once, when the next run makes it
        - a change not made, which stays due, charges nothing for the day it was to take effect
        - an installation that keeps no journal makes the change, and charges nothing
    - a change made late for a tenant that never had a contract
        - charges, made ${when}
        - beside it, one that had a contract is charged each period since the date
    - where the platform keeps the account, the run of its scheduled changes reaches it
        - started through the platform module, it asks the journal for what came before the change
- `packages/nest/tests/a-scheduled-change-takes-effect-when-it-was-scheduled-for.test.js`
    - a scheduled change, its contract and the journal
        - charges every period once, the new one from the moment it was scheduled for at its new
          price
- `packages/nest/tests/a-scheduled-change-waits-for-the-retirements-move-due-before-it.test.js`
    - what the months cost where the move was due before the change
        - the change ${what}: the move first, and each pays from its own date
        - as where the run of the moves came on the date
        - also where the subscription ended before any run came
- `packages/nest/tests/the-account-waits-for-a-change-that-is-due.test.js`
    - what the account charges while a scheduled change is due
        - ${when}, no period of the old plan from the date
        - ${what}: the account does not wait
        - a cancellation that takes effect a millisecond after the date leaves the change to be
          made: the account waits
        - asked for what came before a change made now, it charges the periods running then
        - it says that it waits, for whom and since when, once in each run that finds it waiting
        - where ${what}, it says nothing of waiting
        - an add-on booked meanwhile is charged with the change, for the days from its booking
- `packages/nest/tests/the-time-since-a-retirements-date-is-charged-where-no-move-came.test.js`
    - a change of the tenant’s own is due before the move, and a run still makes it
        - ${what}: the change made ${when}
        - the operator reads no credit from the date once the subscription is over, and none is
          booked
        - the tenant takes BUSINESS in its place: DMS is credited from the date, once and as shown
        - the tenant ends the subscription at once beside a change ${what}: credited as shown
        - the tenant ended the subscription at once and comes back › on BUSINESS: the days until the
          end are charged as shown
        - the tenant ended the subscription at once and comes back › through a checkout offer: the
          days until the end are charged
- `examples/notesapp/tests/integration/a-deletion-waits-for-a-plan-change-that-is-due.integration.test.mjs`
    - a tenant of the notes app whose plan change waits is due for deletion, on PostgreSQL
        - once the add-on has a price, the month is charged and the next run deletes it

<!-- END proof -->
