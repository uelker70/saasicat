---
'@saasicat/core': patch
'@saasicat/nest': patch
---

A tenant whose add-on holds its usage can move to another plan

The preview of a plan change held today's usage against the limits of the target
plan alone and forgot the add-ons that run on beside it. A tenant on a plan with
25 GB who had booked 250 GB more and used 100 GB was told to delete files before
it could take a larger plan with 25 GB, and the change was refused with
`400 PLAN_CHANGE_BLOCKED` (`QUOTA_OVER_TARGET`); the page also listed the
features of that add-on as lost. Taking a newer plan version that lowers a
quota was refused the same way.

Usage is now held against what the tenant has once the change has taken effect
(`SC-CHG-035`): the plan version it binds, the add-ons still running that day,
each in the version it runs on then, and special limits. The preview, the plan
change, the activation at onboarding and the version switch ask the same
calculation the contract of the change is written from.

- `limitsCheck.<quota>.targetMax` of the preview is that number, and
  `featuresLost` names what neither the plan nor such an add-on grants. The
  plan's own quotas stay in `target.plan.quotas`. A page that shows
  `limitsCheck` needs no change.
- Special limits are counted as well. A tenant whose special limit is higher
  than the target plan's is no longer refused; one whose special limit is lower
  is held to it.
- An add-on cancelled for the day of a scheduled change or before does not
  count.
- Two more refusals are gone. A change of rhythm, or an activation on the plan
  already booked, is no longer refused for usage above the limits of today; the
  preview still shows it as `exceeded`. A newer version that takes a feature
  away is no longer refused for usage above a quota it leaves as it is or
  raises.
- A change of rhythm no longer carries the warning `FEATURE_LOST` or
  `FEATURES_LOST`. Where an add-on ends by the day it takes effect,
  `featuresLost` and `targetMax` show what is left then.
- `QUOTA_OVER_TARGET` reads "exceeds the limit of … you would have on the …
  plan", because the limit is no longer the plan's alone. Its code and its
  values are the same; a translation of your own keeps working.
- The calculation is `EntitlementService.computeLimitsAfter`, which is public
  with its parameter type `ChangeOfThePlan`. A stand-in for the entitlement
  service in your own tests has to answer it as well once it serves
  `GET billing/plan-change-preview`, a plan change or a version switch.
