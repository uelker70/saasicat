---
'@saasicat/core': minor
'@saasicat/spec': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/invoice-zugferd': minor
'@saasicat/ui-vue': minor
---

A scheduled plan change costs what was shown, however late it is made

From the date a plan change was scheduled for, the subscription and its add-ons
cost what the tenant was shown, whether the renewal or the run that makes the
change comes first, and however late that run is (`SC-PRIC-147`). A tenant
moving from 99 to 49 a month on 1 December, whose change was made on 5 January,
was charged 99 for December; they are now charged 49 for each month since the
date. While a change is due and not made, the account charges nothing from its
date on, and the log says so.

A tenant who cancels, changes plan or comes back while a change is due acts on
the plan it changes to: the change is made first, and the page asks again where
that moved what it showed (`SC-CHG-041`). A cancellation settles a change only
where none of its days would be left, or where it would begin a year that the
subscription does not last (`SC-CANC-043`).

This corrects 1.0.0-rc.34, whose changelog said that a change takes effect when
the run makes it where another contract began since. Only its contract begins
then; its price, its periods and the billing day count from the date
(`SC-CHG-040`). The operator's page and the subscriber's confirmation name the
day the price of such a contract holds from.

- **Breaking:** `ImmediatePlanChangeInput` gains `periodsCountFrom` and
  `minimumTermUntil`, both required. A `TenantSubscriptionWritePort` of your own
  reads them in `changePlanImmediate`; no compiler reports a field it leaves
  unread, the persistence contract does.
- **Breaking:** `AdminContractLine` gains `pricedFrom`, required.
- **Breaking:** a stand-in for `SubscriberChargeService` needs
  `recordChargesBefore` as well. Call it instead of `recordDueCharges` before a
  plan change or a billing window your own code writes.
- **Do this:** renew subscriptions that wait for their change like any other,
  their add-ons included.
- **Do this:** name a change in `findDuePendingPlanChanges` until it is made,
  also after the subscription or its contract has ended.
- **Do this:** look for open `SCHEDULED_PLAN_CHANGE_FAILED` entries in the audit
  log. That tenant is charged nothing from the date on until the cause is gone.
- **Do this:** conclude an offer for a tenant whose subscription ended without
  `tx`, and write the subscription in `within`.
- More answers with `409`: `SUBSCRIPTION_CHANGED`, `CANCELLATION_TERMS_CHANGED`,
  `TENANT_RETURN_DUE_CHANGED`, `VERSION_OFFER_CHANGED` and
  `BUNDLE_VERSION_OFFER_CHANGED` where a change or a retirement's move that was
  due was made first.
- A start without `tenantBilling.pendingPlanQueryPort` warns that nothing makes
  the changes tenants schedule.
- The first run after the update makes the changes earlier versions left due,
  and charges from their date on each period nothing has charged yet.

See "A due change holds its date" in `docs/guides/upgrade-to-1.0.md`.
