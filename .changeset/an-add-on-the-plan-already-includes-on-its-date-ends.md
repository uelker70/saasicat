---
'@saasicat/core': minor
'@saasicat/nest': minor
---

An add-on the plan already includes on its date ends instead of moving

A tenant takes version 2 of the Archive add-on, which brings only the document
store, for the end of the booking's term on 1 February, and in January changes
to Business, which includes the document store. On 1 February Archive now ends,
instead of moving onto version 2 and being charged beside Business for what
Business holds. Wherever a booking is set to continue on another version of its
add-on at a date — a switch taken for the end of its term, or the replacement of
a retired version — the run asks on that date whether the plan of that day and
the other add-ons running, each on the version it runs on that day, hold every
feature of that version, and where they do it ends the booking on the date
(`SC-BUN-079`). The bookings due to move that day are weighed together, as a
change of plan weighs them: of two whose versions hold each other with the plan,
the dearer ends and the other moves, the older ending where they cost the same,
whichever run comes first. The end is recorded, the contract the run writes
names it and no longer bills the booking, and nothing is charged for it from the
date. The tenant loses no feature and need not do anything. On this step and on
every other that ends an add-on another holds whole — a change of plan, a newer
version taken, a booking — and wherever an offer, a notice or an announcement
asks whether a version is held, an add-on holds for another only the features it
keeps on every version it is set to move onto afterwards: Premium, which brings
the calendar today and switches on 1 March to a version without it, no longer
ends Archive for its calendar before then. A version that adds
to a quota moves as before, and so does one held only in part, and a booking
cancelled for a later day that the booking store cannot bring forward. Where it
cannot be read whether the version is held, the booking stays where it is and
the step stays due: the run counts it as failed, logs it once per run and audits
it once, the add-on page counts it as overdue, and the next run decides again.
The early switch to a replacement held already says that the date asks again and
that the add-on ends then where the plan and the other add-ons still hold it,
or, for one that adds to a quota, that it moves all the same.

- Breaking for code of your own: `AddOnEndedBy` has two more kinds,
  `add-on-version-switch` and `add-on-retirement-move`, each with
  `toBundleVersionId`; a switch over `by.kind` that checks it handled every kind
  takes them in. A catalogue that copies `ERROR_MESSAGES_EN` or
  `ERROR_MESSAGES_DE` takes the new sentence of
  `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED` and adds one.
- New: `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA` (`bundleName`,
  `coveredBy`, `date`); the audit actions
  `BUNDLE_VERSION_RETIREMENT_ENDED_INCLUDED` and
  `BUNDLE_VERSION_SWITCH_ENDED_INCLUDED`; the failure reasons `held-not-read`
  and `add-on-not-ended`; `addsToAQuota`, `addOnsADateEnds` and
  `featuresHeldForOthers`, exported from `@saasicat/core`, with the optional
  `RunningAddOn.keeps` and an optional last argument of `resolveBundleCoverage`;
  optional last arguments of `BundleRetirementMoveService` and
  `BundleVersionSwitchRunService`, which Nest injects.

`SC-BUN-080` supersedes `SC-BUN-049`, and `SC-BUN-081` supersedes `SC-BUN-059`.
The upgrade guide lists every changed signature, in "An add-on the plan already
includes on its date ends instead of moving".
