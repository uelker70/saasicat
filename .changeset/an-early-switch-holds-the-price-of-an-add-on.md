---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

An early switch of the plan keeps the price of an add-on until the date the tenant was told

A tenant who switched early to the replacement of their plan's version kept the
price of the plan until the date, but not that of an add-on that costs more
beside the replacement. At 49 a month with Scan at 12, and 99 with Scan at 20
from 1 February, a switch on 16 November made December and January cost 69 in
place of 61. Now both are held: 61 until the date, 119 from then. The
confirmation says for each such add-on what it keeps costing, up to which day,
and what it costs from then, twice where the add-on moves to another version
before the date (`SC-BUN-116`). A newer version of the add-on that costs no more
keeps the price held.

While one early switch holds the price of an add-on, the other is closed: that
of the add-on's own retired version with
`BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES`, that of the plan, where the replacement
is another plan, with `RETIREMENT_SWITCH_NOT_OPEN`.

- **Breaking:** `PlanRetirementSwitchTerms` requires `addOnsHeld`, the prices
  held as the new `AddOnPriceHeld`, `[]` where none is, as `retirementSwitch` of
  `GET billing/usage` and the `terms` of `409 RETIREMENT_SWITCH_CHANGED` state
  it. It is optional in `RetirementSwitchShape`.
- **Breaking**, where you write the whole catalogue: `TenantPlanSectionI18n`
  requires `versionRetiredSwitchAddOnHeld`.
- `RetirementContractTerms` hands a `ContractFreezePort` of your own
  `addOnPriceHolds`, what to hold for each booking. The contract carries one
  more discount line for each, and the account an entry with that line's key as
  `sourceRef`.
- `RetirementSwitchService` and `BundleRetirementSwitchService` take the
  `SubscriptionContractRepository` last, optional.

The manual steps are in `docs/guides/upgrade-to-1.0.md`, "An early switch of the
plan holds the price of an add-on".
