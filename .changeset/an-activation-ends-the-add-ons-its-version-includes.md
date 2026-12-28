---
'@saasicat/nest': minor
---

Activating a plan again ends the add-ons its version on sale includes

An activation binds the version of the plan on sale. Where the tenant was on that plan
already, the add-ons were not weighed beside the version it bound: Standard at 49 a month
with DMS at 15, activated again on 20 December while a version at 52 that includes DMS was
on sale, went on at 67 a month. Now DMS ends with the activation, 5.81 is credited for the
12 of 31 days left of it, and a month costs 52, as after a change to another plan
(`SC-CHG-054`, which supersedes `SC-CHG-039`).

An activation ends nothing only where the subscription is on the version on sale already,
no change to another version is scheduled, and nothing is left over that a store could not
end before. An add-on that brings a feature the version lacks, or a quota, runs on. Where
another version goes on sale while an activation is being decided, it is refused with
`409 SUBSCRIPTION_CHANGED` and nothing is written, so no add-on ends beside a version it
was not weighed against.

`PlanChangePreviewService.preview` with `appliedAt` names the price, the quotas and the
features of the version the activation binds in `target`, and no longer those of the
version the tenant is on, and it reports `NO_CHANGE` only where that version stays as well;
`changeType` goes on comparing the plan and the rhythm.
`PlanChangePreviewService.versionOnSaleOf` is gone: `target.planVersionId` names that
version. An activation in a rhythm only the older version was sold in is refused with
`PLAN_NOT_SOLD_IN_CYCLE`, and one only the version on sale is sold in no longer is.

- **Breaking:** a `TenantSubscriptionWritePort` of your own that binds plan versions has to
  bind the one on sale at an activation, or the activation is refused with
  `409 SUBSCRIPTION_CHANGED`. One that binds none has to set `bindsPlanVersion: false`: a port
  that leaves it out is taken to bind.
