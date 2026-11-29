---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/cli': minor
---

A contract records the plan booked, and a trial is granted over it

A contract written while a trial ran — re-frozen when an add-on was booked or
cancelled, or by `<app> contracts refresh --full` — priced the plan booked but
recorded the quotas and features of the trial's plan, so after the trial the
tenant was granted less than it paid for. A contract now records the plan its
plan line prices, during a trial, a pilot and a wait on sales alike
(`SC-SPEC-011`, `SC-SPEC-012`). While one of them holds, the plan your
installation names for it, where it is another than the contract in force
records, is granted in place of that plan, beside the add-ons the contract
records as they were agreed, and the contract applies in full from the moment it
ends (`SC-SPEC-013`); one naming the plan the contract records grants the
contract as agreed. See "A trial, a pilot
or a wait on sales is granted over the contract in force" in
`docs/guides/upgrade-to-1.0.md`.

- An add-on booked, cancelled or reinstated in a trial with no contract in
  force writes no contract, as a plan change in a trial writes none: the
  contract is frozen when the trial converts.
- **Breaking:** `ContractFreezePort` gains `hasContractInForce(tenantId, at)`;
  a port of your own, or a stand-in typed as one, implements it.
- `resolveEntitlementPlan` takes `{ forContract: true }` as an optional fourth
  argument and then answers the plan a contract records rather than the plan
  named for a trial, a pilot or a wait on sales.
- The contract freeze refuses a billing rhythm other than `MONTHLY` or
  `YEARLY`, spelled exactly so — `yearly` from a column of your own, an empty
  one — with a `RangeError` before anything is read, rather than writing a
  yearly subscription at its monthly price (`SC-PRIC-106`). The previews of a
  plan change and of an add-on booked or cancelled refuse it the same way
  (`SC-PRIC-107`). `@saasicat/core` exports `BILLING_CYCLES` and
  `assertBillingCycle`.
- `contracts refresh --full` writes a successor only for a contract whose
  content would change. A contract whose parties the subscriber migration
  copied keeps its charges held with `SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED`
  where it comes out the same, and a successor does not release the period
  running when it is written: that period stays with the contract in force at
  its start. The upgrade guide, the guide to changing the feature vocabulary
  and the command's help say so.
