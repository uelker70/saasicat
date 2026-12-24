---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue-tenant': minor
---

Onboarding answers its warnings as codes

A German customer whose add-on could not be booked with the plan read `Bundle
'bv-dms' could not be booked: …`, an English sentence with an internal
identifier. Each entry of `warnings` in the answer of
`POST billing/onboarding/initial-subscription` is a code with its values now, and
names the add-on by its name (`SC-REG-024`). German and English sentences ship
for the six new codes. A refusal of a booking or of a promo code keeps its own
code.

Seven of those refusals named the add-on by an identifier in both languages, on
the booking and its preview as well: not found, not published, superseded, not
on sale yet, deleted, sold through a contract only, booked already. They say
"this add-on" now; their codes and `params` are unchanged.

What a store said when it failed no longer leaves the server: not in a warning,
and not in `ONBOARDING_CREATE_FAILED`, whose `params` are empty now. A promo code
refused while the plan is written with it is answered with its own code instead
of `ONBOARDING_CREATE_FAILED`, and `OnboardingConfigurator` says it in your
`i18n.promoReason` text for the reason.

Two cases that said nothing now warn: add-ons chosen for a subscription without
an id, and a promo code a store took without answering a redemption. The audit
entry of the sign-up names the add-ons that were not booked.

This breaks a page that reads `warnings` as strings. The upgrade guide has the
steps under "Onboarding answers its warnings as codes".
