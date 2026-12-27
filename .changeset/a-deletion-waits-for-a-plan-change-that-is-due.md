---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/persistence-testing': minor
'@saasicat/spec': minor
'@saasicat/cli': minor
'@saasicat/ui-vue': minor
---

A tenant is not deleted while a change of its plan is due and not made

**Your tenants:** a subscriber chose another plan, the change could not be made
on its date, and the subscription ended. From that date on nothing is charged
until the change is made, and the deletion took what was owed with it. The run
now holds such a tenant from its deletion day on, says so in the server log once
a day and keeps `plan-change-due` with the end (`SC-PRIV-033`). A run that makes
the change takes the hold away, and the next one deletes the tenant. The day the
tenant was told and its reminders stay as they are. An installation without
`pendingPlanQueryPort` has nobody who makes such a change, and waits for none;
nor is a tenant held that never had a contract, since it was charged nothing.

**The deletion run charges first.** Before it begins a deletion it brings the
tenant's account up to date, the periods included that your renewal never
opened, and begins none where that fails: once the subscription is erased,
nothing can be charged from it any more. An account that cannot be read holds the
deletion as `account-unreadable`, which the operator sees and may delete past.
While a change is due, `SubscriberChargeService.recordDueCharges` charges every
period before its date as well, whether your renewal opened it or not.

**A change into the year that the end settles** is never made (`SC-CANC-043`), yet it
kept `computeNextPeriod` and `computeNextBundlePeriod` from opening the last months
before that end, so a renewal that came late charged none of them. Pass
`pendingBillingCycle` beside `pendingEffectiveAt`, and both open them.

**The operator** reads the reason on the tenant's page and with
`tenants delete-now`, together with what deleting the tenant loses, and can
delete it all the same (`SC-ADM-075`, which supersedes `SC-ADM-061`). A deletion by
hand charges nothing first, so its preview names what is not charged yet, per
currency and net, and that it is lost (`uncharged`, `SC-ADM-077`): what a run of the
charging before the deletion would still charge, and apart from it what your renewal
has to open first. An amount that changed since the preview refuses the
confirmation.

**What you do** (each step in the upgrade guide's section "A tenant is not
deleted while a change of its plan is due and not made"): apply
`constraints.postgres.sql` before the new version starts, or widen the two checks
where you keep them in migrations of your own; stop every older instance before
the first new one starts, and do not go back without the guide's steps, since an
older one cannot read `plan-change-due` and its deletion run then fails for every
tenant; look for open
`SCHEDULED_PLAN_CHANGE_FAILED` entries of tenants whose subscription ended; and
name a due change in your `findDuePendingPlanChanges` after the subscription's
end too, and the scheduled change in your `SubscriptionUsagePort.listByIds`,
which the persistence contract now checks.

**Breaking:** `PlatformDeletionHold`, `TenantDeletionHalt` and the `reason` of a
held deletion have the new member `plan-change-due`, the last two
`account-unreadable` as well, and `DeletionHoldInputs` the required fields
`planChangeDue` and `accountUnreadable`, `AdminTenantDeletionPreviewAllowed` the
required field `uncharged`; exhaustive `switch`es and code that
builds the inputs add them. `deletionHoldReleaseEffect` and `deletionHoldReleaseText`
(`@saasicat/ui-vue`) take only a hold the operator can take away at the tenant.
