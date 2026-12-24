---
title: Trials, pilots and negotiated arrangements
---

Not every subscription is an ordinary paid one. A trial commits to nothing, a pilot is a granted
arrangement, and an enterprise deal may sit with sales for weeks. Each of them answers the
questions in the previous chapters differently, and this chapter says how — because the failure
mode is a rule written for the ordinary case being applied to one of these.

### SC-SPEC-001 — A trial commits to nothing, so a plan change during one takes effect at once

🟢 Deferring an upgrade to the end of a trial withholds the very thing the customer asked to try.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/codegen-drift.test.js`
    - Q.4 Codegen drift gate
        - every schema has a generated file, and every generated file a schema
        - a schema with no title is refused rather than generated as undefined
        - ${genFile} is in sync with ${file}
- `packages/nest/tests/an-immediate-change-may-not-shorten-the-term.test.js`
    - a trial commits to nothing, so nothing is deferred to protect it
        - the matrix asks more of a trial than of a term
        - on trial, ${label} takes effect ${expected ? 'now' : 'at term end'}

<!-- END proof -->

### SC-SPEC-002 — Cancelling during a trial ends the trial, and no sooner

🟢 It lands when the trial does. Ending it on the spot would take the trial away as the price of
saying they do not want to convert; treating it as a term meant a customer cancelling a
yearly-cycle trial bought a year.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - a trial has an end, not a term
        - the cancellation lands when the trial does
        - a notice period does not buy a billing cycle
        - and a paid term five days out still does
        - a trial with no dates at all still lands now

<!-- END proof -->

### SC-SPEC-003 — A notice period never applies to a trial

🟢 The window exists so a term cannot be left at the last moment, and a trial has no term to leave.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-lands-at-the-term-end.test.js`
    - a trial has an end, not a term
        - the cancellation lands when the trial does
        - a notice period does not buy a billing cycle
        - and a paid term five days out still does
        - a trial with no dates at all still lands now

<!-- END proof -->

### SC-SPEC-004 — Switching plans during a trial carries the remaining trial time over

🟢 The time already used is deducted rather than restarted, and repeated switches do not accumulate
or lose days. Where the plan being moved to has no trial, the trial end stays where it was.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/trial-carryover.test.js`
    - carries remaining trial time to a target plan with a longer trial
    - is drift-free across repeated switches (reconstructs trial start)

<!-- END proof -->

### SC-SPEC-005 — A trial grants the trial's entitlements, not the booked plan's

🟢 And it opens no billing period; the agreement is frozen when the subscription becomes a paid one.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-trial-a-pilot-and-a-wait-on-sales-beside-a-contract.test.js`
    - while an arrangement holds, the plan named for it is granted over the contract
        - a trial grants its plan
    - with no contract in force, an arrangement grants the plan named for it
        - a trial grants its plan
    - a trial with no contract in force
        - an add-on booked in it writes none, and is granted on the trial plan
        - an add-on cancelled in it writes none either
        - booking and reinstating an add-on ask for the party alone, and write none
- `packages/nest/tests/entitlement-plan-resolution.test.js`
    - resolveEntitlementPlan — Trial / Pilot / Pending
        - Default: no override → subscription.plan
        - Pilot: pilotEntitlementPlan overrides
        - Pilot without config: falls back to subscription.plan
        - TRIAL: subscription.trialEntitlementPlan wins
        - TRIAL without trialEntitlementPlan: falls back to defaultTrialEntitlementPlan
        - TRIAL with no config at all: falls back to subscription.plan
        - PENDING_SALES: pendingSalesEntitlementPlan overrides
        - Pending plan change: takes effect once pendingEffectiveAt is in the past
        - Pending plan change: does NOT take effect while pendingEffectiveAt is in the future
        - Pilot beats pending plan change: Pilot dominates
        - TRIAL beats pending plan change: Trial dominates

<!-- END proof -->

### SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's

🟢 💰 The trial is a grant while it runs (`SC-SPEC-005`), not part of what the tenant agreed to. A
contract written while it runs — re-frozen when an add-on is booked or cancelled, or by a full
re-freeze (`SC-ENTL-029`) — records the quotas and features of the plan its plan line prices. After
the trial the tenant is granted what it pays for, and a full re-freeze of a contract concluded at
sign-up proposes no change.

_Source:_ #537

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-trial-a-pilot-and-a-wait-on-sales-beside-a-contract.test.js`
    - an add-on booked during the trial
        - re-freezes the contract with the booked plan’s quotas and the add-on’s
        - after a plan change in the trial, re-freezes it with the plan moved to
    - an add-on cancelled during the trial
        - re-freezes the contract with the booked plan’s quotas, the add-on left out
    - a full re-freeze during the trial
        - proposes no change to what the contract measures
        - applied, leaves the contract as it was concluded
        - applied where a feature was added to the version, the successor is measured as booked
    - the end of the trial
        - a contract written in the trial is the one a re-freeze after it composes
        - after it, the tenant is granted what its contract prices
- `packages/nest/tests/entitlement-plan-resolution.test.js`
    - resolveEntitlementPlan — the plan a contract records
        - TRIAL: the plan booked, not the subscription’s trial plan
        - TRIAL: the plan booked, not the default trial plan

<!-- END proof -->

### SC-SPEC-012 — A contract written during a pilot or while waiting on sales records the plan booked

🟢 💰 As during a trial (`SC-SPEC-011`): the pilot's plan and the interim plan are granted while
they hold (`SC-SPEC-013`), not part of what the tenant agreed to. A contract written meanwhile
records the quotas and features of the plan its plan line prices, so that once the arrangement ends
the tenant is granted what it pays for.

_Source:_ #537

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-trial-a-pilot-and-a-wait-on-sales-beside-a-contract.test.js`
    - a contract written during a pilot or a wait on sales
        - an add-on booked during a pilot re-freezes it with the plan booked
        - an add-on booked while waiting on sales re-freezes it with the plan booked
- `packages/nest/tests/entitlement-plan-resolution.test.js`
    - resolveEntitlementPlan — the plan a contract records
        - Pilot: the plan booked, not the pilot plan
        - PENDING_SALES: the plan booked, not the interim plan

<!-- END proof -->

### SC-SPEC-013 — A contract in force applies once the trial, the pilot or the wait on sales ends

🟢 Until then the plan named for the arrangement is granted over it (`SC-SPEC-005`, `SC-SPEC-006`,
`SC-SPEC-009`); from the moment it ends — the trial converted, the pilot withdrawn, the sale
concluded — the contract is. Where the installation names no plan for the arrangement — no trial
plan, no `pilotEntitlementPlan`, no `pendingSalesEntitlementPlan` — nothing is granted over the
contract, and it applies throughout.

_Source:_ #537

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-trial-a-pilot-and-a-wait-on-sales-beside-a-contract.test.js`
    - once an arrangement ends, the contract is granted
        - a trial: its plan up to its last moment, the contract from the first after it
        - a pilot withdrawn
        - a sale concluded
        - a pilot the installation names no plan for is granted its contract throughout
- `packages/nest/tests/a-trial-converts-whole-or-not-at-all.test.js`
    - what follows a conversion that stands
        - what the tenant may use is the plan paid for at once

<!-- END proof -->

### SC-SPEC-006 — A pilot arrangement outranks every other way of resolving what a tenant may do

🟢 Ahead of trial, ahead of a pending negotiation, ahead of a scheduled change.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-trial-a-pilot-and-a-wait-on-sales-beside-a-contract.test.js`
    - while an arrangement holds, the plan named for it is granted over the contract
        - a pilot grants its plan
    - with no contract in force, an arrangement grants the plan named for it
        - a pilot grants its plan
- `packages/nest/tests/entitlement-plan-resolution.test.js`
    - resolveEntitlementPlan — Trial / Pilot / Pending
        - Default: no override → subscription.plan
        - Pilot: pilotEntitlementPlan overrides
        - Pilot without config: falls back to subscription.plan
        - TRIAL: subscription.trialEntitlementPlan wins
        - TRIAL without trialEntitlementPlan: falls back to defaultTrialEntitlementPlan
        - TRIAL with no config at all: falls back to subscription.plan
        - PENDING_SALES: pendingSalesEntitlementPlan overrides
        - Pending plan change: takes effect once pendingEffectiveAt is in the past
        - Pending plan change: does NOT take effect while pendingEffectiveAt is in the future
        - Pilot beats pending plan change: Pilot dominates
        - TRIAL beats pending plan change: Trial dominates

<!-- END proof -->

### SC-SPEC-007 — Granting, withdrawing or extending a pilot is a deliberate operator act

🟢 It needs a second factor and an explicit confirmation, and it is recorded.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/pilot-dialogs.test.ts`
    - PilotCreateDialog
        - blocks submitting while required fields are missing
        - draws the plan picker from the options passed in
        - derives the slug from the name
    - PilotEditDialog
        - adopts plan, end date and note from the row
        - draws the same plan picker as the create dialog
        - offers preset buttons for the end date
    - a pilot dialog shows what the route answered
        - creating › a refused address reads as the catalogue sentence, and the prompt closes
        - creating › an application's own refusal reads as the route worded it
        - creating › a refused code keeps the prompt open and says so; the next code creates the
          pilot
        - creating › a failure of the route closes the prompt and reads as the status sentence
        - creating › a second factor not set up is said in the banner, not asked for again
        - creating › without a second factor, the refusal reads the same
        - editing › a refused code keeps the prompt open and says so; the next code saves
        - editing › a failure of the route closes the prompt and reads as the status sentence
    - the pilot subscriber's address
        - where a contract needs it, "Create" stays off until street, postal code, city and country
          are there
        - where it says so, the dialog says why the address is asked for
        - under ${what}, "Create" is on without an address and sends no subscriber
        - where it is optional, what was entered is sent
        - opened again, the dialog starts without the address entered before
        - each address field stops where the route would refuse it, so "Create" is never on for too
          long a line
        - the name and the VAT number stop where the platform would refuse them as the legal name
          and a tax identifier
        - every address field is labelled for the input it names

<!-- END proof -->

### SC-SPEC-010 — The operator gives a pilot's subscriber its address, required under a tax adapter

🟢 💰 The pilot dialog asks for the street, a second line, postal code, city and country of the
pilot's subscriber and sends them as `subscriber`. Where a tax adapter decides, the manifest says
that a contract needs the full address, and the dialog does not submit until the street, postal
code, city and country are given, since the pilot's first contract would otherwise be refused
(`SC-PRIC-069`); without one they are optional, and none entered sends none. The pilot routes are
the application's: it creates the subscriber with the address, refusing an incomplete one as
`SC-SUB-048` does, and the dialog shows the refusal in the interface's language.

_Source:_ #528

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-manifest-says-whether-a-contract-needs-the-address.test.js`
    - where a tax adapter decides, a contract needs the full address
    - without a tax adapter, it does not — said, not left out
    - a manifest built without the field is still one the schema takes, and it takes no other answer
- `packages/ui-vue/tests/a-pilot-subscriber-is-given-its-address.test.js`
    - where a contract needs the full address
        - an empty address lacks the four an invoice names, in their order
        - all four given lack nothing, and are sent trimmed with the country upper-cased
        - a city of blanks is no city
        - the second line is never required, and sent when given
    - where it does not
        - an empty address lacks nothing and sends nothing
        - blanks alone send nothing either
        - a city alone is sent alone
- `packages/ui-vue/tests/component/pilot-dialogs.test.ts`
    - the pilot subscriber's address
        - where a contract needs it, "Create" stays off until street, postal code, city and country
          are there
        - where it says so, the dialog says why the address is asked for
        - under ${what}, "Create" is on without an address and sends no subscriber
        - where it is optional, what was entered is sent
        - opened again, the dialog starts without the address entered before
        - each address field stops where the route would refuse it, so "Create" is never on for too
          long a line
        - the name and the VAT number stop where the platform would refuse them as the legal name
          and a tax identifier
        - every address field is labelled for the input it names

<!-- END proof -->

### SC-SPEC-008 — A negotiated arrangement is expressed as limits set for that tenant

🟢 Limits set for the tenant replace the plan's; features set for the tenant are added to the plan's.
The two behave differently on purpose: a negotiated limit is a substitution, a negotiated feature
is an addition.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/entitlement-aggregation.test.js`
    - applyCustomLimits
        - null/undefined custom: no change
        - quotas override overwrites field by field
        - features override adds
        - mutation of the input is forbidden (pure function)

<!-- END proof -->

### SC-SPEC-009 — A subscription waiting on a negotiated contract falls back to a named interim plan

🟢 It has no billing period, and cancelling it takes effect immediately, because there is nothing
running to see out.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-trial-a-pilot-and-a-wait-on-sales-beside-a-contract.test.js`
    - while an arrangement holds, the plan named for it is granted over the contract
        - a wait on sales grants the interim plan
    - with no contract in force, an arrangement grants the plan named for it
        - a wait on sales grants the interim plan
- `packages/nest/tests/entitlement-plan-resolution.test.js`
    - resolveEntitlementPlan — Trial / Pilot / Pending
        - Default: no override → subscription.plan
        - Pilot: pilotEntitlementPlan overrides
        - Pilot without config: falls back to subscription.plan
        - TRIAL: subscription.trialEntitlementPlan wins
        - TRIAL without trialEntitlementPlan: falls back to defaultTrialEntitlementPlan
        - TRIAL with no config at all: falls back to subscription.plan
        - PENDING_SALES: pendingSalesEntitlementPlan overrides
        - Pending plan change: takes effect once pendingEffectiveAt is in the past
        - Pending plan change: does NOT take effect while pendingEffectiveAt is in the future
        - Pilot beats pending plan change: Pilot dominates
        - TRIAL beats pending plan change: Trial dominates
- `packages/nest/tests/every-way-a-tenant-meets-the-end.test.js`
    - a tenant still waiting on sales
        - cancels immediately, because nothing was ever committed
        - and one that did get a period keeps it

<!-- END proof -->
