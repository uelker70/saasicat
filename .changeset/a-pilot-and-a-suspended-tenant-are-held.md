---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/spec': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/cli': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A pilot and a suspended tenant are no longer deleted on their deletion day, and
the operator deletes a tenant by hand

**Your tenants:** the platform now holds the deletion of a tenant whose
subscription is a pilot, or may be one because the `SubscriptionUsagePort` does
not answer for it, and of one the operator suspended, on the day and after it,
for as long as that lasts (`SC-PRIV-030`). It begins nothing, says so in the
server log once a day, reminds the tenant of nothing and tells it no day
(`SC-CANC-037`, `SC-CANC-038`); a held pilot can still come back after the day
(`SC-CANC-039`). Once the hold falls away after the day, the next run deletes
the tenant without another reminder. A suspension your application keeps
itself holds nothing: only the platform's suspension does. On the first run
after the upgrade, every pilot and suspended tenant past its day stays; decide
for each whether it goes.

**New:** the operator deletes a tenant whose subscription ended before its day
for a legal reason, or after it where only the platform holds it, from the
tenant's page or with `tenants delete-now` — the name typed, a kind and a
reason, the second factor (`SC-ADM-019`, `SC-ADM-061`). With
`tenants resume-deletion` a deletion goes on that a run halted over a lost
commercial record, any loss accepted in writing (`SC-PRIV-031`). The
subscriber's record names who moved a deletion off its day and why
(`SC-PRIV-029`, `SC-ADM-063`). The users page keeps the confirming button of a
password reset or a deactivation disabled until a reason is written; a confirm
port of your own reads that from `UiConfirmPrompt.required`, `isWrittenAnswer()`
is the rule, and a blank reason it lets through is refused with a notice
(`SC-ADM-020`).

**What you do** (each step, with its file and reason, in the upgrade guide's
section "A pilot and a suspended tenant are not deleted on their day"): run
`1.0-the-deletion-record-says-what-moved-its-day.postgres.sql` and adopt
fragments 29 and 33; give ports of your own
`SubscriptionEndPort.recordDeletionHeld`, `TenantDeletionRecordPort.resume` and
`SubscriptionUsagePort.listByIds`, which the start now requires; register the
two commands; complete exhaustive `switch`es over the new halts and refusal;
pass `transactionRunner` to a hand-wired `TenantAccessModule`.

**Breaking:** `returnDeletionLiftedUndated` is gone from `TenantPlanSectionI18n`
(`@saasicat/ui-vue-tenant`). `AdminConfirmDialog` (`@saasicat/ui-vue`) compares
the typed name as the server does, passes it to `confirm`, stays open where
`confirm` resolves `null` and disables confirming for `confirm: null`. A
platform command refused with a code and the status `503` exits with 4 instead
of being thrown on. `user reset-password`, `user deactivate` and
`user reassign-admin` refuse a `--reason` of nothing but blanks as they refuse
none (`SC-ADM-020`).
