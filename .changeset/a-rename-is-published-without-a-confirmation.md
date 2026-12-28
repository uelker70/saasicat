---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
---

A version that only renames a feature is published without a confirmation

Where a feature `replaces` another in your code, publishing a plan or an add-on version now compares
the two versions by the names features go by today (`SC-PLAN-032`). A version that writes the feature
with its new key no longer counts as taking it away: the admin publishes it without the tick, the
routes without `forceRegressive`, and the rename stands on a line of its own with both keys. The
comparison on a plan's page and in the plan editor reads the same.

On a narrow window that comparison now breaks a long line instead of cutting it off. Its arrows, and
the selected version of a plan in the dark theme, have enough contrast to be read.

A version that also drops another feature, lowers a quota or costs more is confirmed as before, and
so is one whose new key is still `plannedOnly`, in the catalogue's entries or in the plan catalogue.

Where the server finds a loss the page did not know of, because the draft was changed meanwhile or
the new key was marked as `plannedOnly`, the dialog that publishes an add-on now shows it and asks
for the confirmation. Before, it could only show the refusal. For a plan as for an add-on, the dialog
then also reads the draft again, so the price it states is the one the refusal names.

- `changes` of `PLAN_VERSION_REGRESSION` and `BUNDLE_VERSION_REGRESSION`, and `publishedChanges` of
  a version, may hold an entry `features.renamed` with the direction `NEUTRAL`.
- Where your code says that features replace each other in a circle, publishing a further version is
  refused with the new code `FEATURE_REPLACES_CYCLE`, and the pages for plans and add-ons name the
  circle. Correct the `replaces` in the code.
- `@saasicat/core` exports `compareFeatures`, `standingNamesOfCatalogue` and `replacesCycleIn`;
  `classifyPlanDiff` and `classifyBundleVersionDiff` take the names as an optional third argument.

Without a `replaces` in your code, nothing changes.
