---
'@saasicat/nest': patch
---

A plan or an add-on is sold as what it grants, also under the old name of a feature

Where a feature `replaces` another, a checkout offer no longer refuses an add-on that needs the new
one beside a plan still on sale under the old name, and refuses a selection that lacks what the new
one needs (`SC-MKT-039`). A plan sold alone is refused as well where it holds the old name and the new
feature needs something the plan lacks, as the same plan under the new name is today. A feature a
plan or an add-on names as planned only supplies nothing.

The public catalogue (`/billing/plans`, `/billing/bundles`, the marketing catalogue) names the feature
by its new key (`SC-MKT-040`), so a page that words features by key needs the text for that one.
`CatalogBundleUpsellResolver` offers an add-on on sale under the old name for the new feature, and
none for a feature planned only. Whoever builds it by hand passes the discovery snapshot as the last
argument.

The default feature guard (`StaticFeatureGuard`) and the tenant manifest grant the same: a plan under
the old name grants the new feature too, and a feature planned only is granted to nobody, as
`EntitlementService` already has it (`SC-ENTL-003`).

Without a `replaces` in your code and without a feature marked as planned only, nothing changes.
