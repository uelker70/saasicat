---
'@saasicat/nest': minor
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
none for a feature planned only. What is planned only is read from the plan catalogue the grants
come from, on these pages as in an offer; the mark at a catalogue entry decides only where no plan
catalogue is wired. Whoever builds the resolver or `PublicMarketingCatalogService` by hand passes the
discovery snapshot and the plan catalogue source as the last two arguments.

The default feature guard (`StaticFeatureGuard`) and the tenant manifest grant the same: a plan under
the old name grants the new feature too, and a feature planned only is granted to nobody, as
`EntitlementService` already has it (`SC-ENTL-003`).

Without a `replaces` in your code and without a feature marked as planned only, nothing changes. A
route behind the default guard that requires a feature still marked as planned only answers with a
refusal now: take the mark off once the feature is built. The upgrade guide lists every step, under
"The public catalogue names a feature by its new key".
