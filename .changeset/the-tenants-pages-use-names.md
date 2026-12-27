---
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

The tenant's pages call a plan and an add-on by their names

The plan section, the add-ons page and the plan as it was concluded show names where a key, the id of
a version or raw data stood. A subscription that is over says "Ended". The lines between the parts of
the plan card are lines again; they were dots.

**Breaking: `MySubscriptionBundlesPage` books only from `availableBundles`.** Without it, a tenant was
asked to type the id of a version. Now the page says that there is nothing to book. Hand it the
add-ons of `GET public/marketing-catalog`, and `currentPlanName` beside `currentPlanKey`. The prices
in the list are written by your `formatCurrency`; without one they stand there without a currency.

**Breaking, if you use these yourself:**

- `PackageSnapshotPanel` has no `checkoutOfferId` any more, and shows no raw data.
- `PriceLineItem` has `featureCount` in place of `sublabel`.
- The class `.msb-card-key` is `.msb-card-name`.
- Ten messages are gone from `TenantPlanSectionI18n`, seven are new and required where you build the
  whole object, and three read values they did not have before.

The upgrade guide lists them, under "The tenant's pages call a plan and an add-on by their names".
