---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A refusal says its values in words

The sentence of a refusal repeated values as the code spells them, such as `MONTHLY` and
`PLAN_MISMATCH`. The administration and the tenant's pages write "monthly" and "the code does not
apply to this plan" now. The tenant's pages also write the names of plans, quotas and features. The
administration still writes their keys; it writes a month as "July 2026".

**Do this** where your application words the platform's refusals itself, with `resolveErrorMessage`:
pass the values through the new `writeValueParams` of `@saasicat/core` first, with
`REFUSAL_VALUE_NAMES_EN` or `REFUSAL_VALUE_NAMES_DE`. Pass both the `params` and the body itself:
`FEATURE_NOT_LICENSED` and `LIMIT_EXCEEDED` carry their values beside `params`. Without it your
sentences keep the raw values.

**Do this** where you call `adminErrorMessage` yourself: hand it `errorWordingOf(messages)` instead
of `messages.errors`. The old call still compiles, and leaves the states of a review and the types of
a promotion raw. Inside a component, `useAdminErrorText()` does both.

On the tenant's side, `issueValues` and `issueNames` are new in `TenantPlanSectionI18n`. Both are
optional: the pages fill in what they already show.

**Breaking types** in `@saasicat/nest`: the fields of `ValidityWindowCodes` and `ScheduledWindowCodes`
take a code of the platform, not any text.

The upgrade guide shows the calls, under "A refusal is worded by the catalogue, its values too".
