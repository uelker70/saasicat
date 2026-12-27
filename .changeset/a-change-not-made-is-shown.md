---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/spec': minor
'@saasicat/ui-vue': minor
---

The tenant's page says when a change of its plan was due and was not made

**The operator** reads above everything else on the tenant's page that a
scheduled change of plan, or the move to a new version when the old one is
retired, was due and was not made: since when, what is not charged meanwhile, and
why, with what they can do about it (`SC-ADM-076`). A refusal for an add-on names
that add-on, and the advice behind it is what still helps from the date on: the
tenant chooses again while the subscription runs, or the application corrects its
data. Until now the reason was only in the audit log, which a scheduled
change refused for one add-on after another now names each time. Where the
platform writes your contracts (`contractFreeze`), a scheduled change that no run
has tried is not shown for a tenant that never had one, since your application may
leave it out until the tenant concludes a contract.

**What you do:** nothing with `SaaSiCatModule`, its own manifest and a shipped
persistence bundle. Where you build the manifest yourself, announce
`subscriptions.changesNotMade` beside `deletions.read`; where your persistence is
your own, provide an `AuditQueryPort` as `core.auditQuery`, without which the page
cannot name the reason and does not see a failed attempt; and a tenant page of your own reads
`GET admin/tenants/:slug/changes-not-made`. The steps are in the upgrade guide's
section "A change of plan that was not made shows on the tenant's page".

The refusals `BUNDLE_INCOMPATIBLE_WITH_PLAN`, `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`
and `BUNDLE_CYCLE_EXCEEDS_PLAN` carry the add-on's name as `bundleName`, and their
sentences say "add-on" instead of "bundle".

**Breaking:** a `TenantDeletionAdminModule` mounted by hand needs
`ChangesNotMadeService` in scope, which `TenantBillingModule` exports; and a
language of your own for the administration adds `tenants.detail.changesNotMade`.
