---
'@saasicat/nest': patch
---

What a tenant is shown is what a booking does

- An upgrade made after a period ended and before your renewal job came was
  shown as free and charged the difference: from 49 to 99 a month on 21
  December, with the month paid to 1 December, 17.74. The preview and the offer
  of a newer version of the plan now show it (`SC-CHG-044`). They name no gross
  amount until the renewal has come, because the difference is invoiced together
  with the period it opens. A yearly add-on booked in that gap was free too
  where more than a year had passed, and is charged now.
- **Behaviour change:** an add-on that needs a feature neither the plan nor
  another add-on brings is refused when it is booked, when its cancellation is
  taken back and when it is chosen at onboarding, as its preview already said:
  `422 BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED`, or a warning at onboarding
  (`SC-BUN-101`). It was booked and charged before. Look for features that name
  others in `requires`. Add-ons that run already keep running.
- What counts is what the tenant is granted, in the preview too. A feature
  agreed for the tenant alone counts, and one that was replaced counts as its
  successors once each of them (or what replaced it in turn) has code, and as
  itself until then; both were refused in the preview before. A feature you have
  withdrawn still counts, because it comes back. A feature without code
  (`plannedOnly`) does not count, and neither does a plan granted only for a
  trial or a pilot.
- A tenant whose plan, add-on or own agreement names a feature that was
  replaced before it was ever built (`plannedOnly`) has the feature that
  replaced it. At most a contract granted it before, so it was missing during a
  trial. A contract frozen by an earlier release without it gets it when it is
  frozen again; a contract refresh in `features` mode does that.
- A plan change made at the moment a withdrawal of a feature was announced could
  leave its tenant untold, or without the reduction on the plan it moved to.
- The early switch to a plan's replacement states the tax rate of the period
  after the one that runs, also where the renewal is still to come.

See "What a tenant is shown is what a booking does" in
`docs/guides/upgrade-to-1.0.md`.
