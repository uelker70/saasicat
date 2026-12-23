---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

An application converts a trial that ran out in one call

`TrialConversionService.convert(tenantId)`, new in `@saasicat/nest/billing`,
turns a trial that ran out into a paid subscription: active on its plan, under
a contract, with the first period of the plan and of each add-on booked in the
trial, and the first charges. All of it is written or none of it
(`SC-SUB-056`). Before, an application wrote each step itself, and an add-on
whose first period it forgot ran on and was never charged.

- SaaSiCat converts no trial by itself. Whether one is paid for, such as
  whether the tenant has a payment method, is your application's rule, and it
  asks before it calls.
- The subscription is paid from the day the trial ended, however late the call
  comes, or from a later moment you name as `from` (`SC-SUB-057`).
- It is charged for the plan it is on, or the one a change scheduled for the
  trial's end names (`SC-SUB-058`). Where you conclude an offer in a trial, move
  the subscription to the offer's plan, version and rhythm in `within`;
  otherwise the contract concluded is replaced by one for the plan it was on.
- A refusal writes nothing and has a code of its own: `TRIAL_STILL_RUNNING`,
  `TRIAL_CANCELLED`, `SUBSCRIPTION_IS_NO_TRIAL`,
  `TRIAL_CONVERSION_START_OUT_OF_RANGE`, `TRIAL_CONTRACT_NOT_BEGUN` and
  `TRIAL_CONTRACT_ENDED` are new. A second call writes nothing and answers what
  stands.

A contract written again without an add-on, which was cancelled before the
contract began or ended while it ran, no longer keeps the add-on's promotion as
a discount on the plan (`SC-PRIC-130`): with an add-on at 10 that was free, it
said 39 for a plan at 49, and says 49.

For integrators with stores of their own: a `TenantSubscriptionWritePort` adds
`convertTrial` and a `SubscriptionBundleRepository` adds `openFirstPeriod`, both
optional; without them no trial, or none with an add-on, is converted. A
persistence contract harness without them declares the gaps `trialsConverted`
and `bookingsFirstPeriodOpened`. The upgrade guide lists the steps under "A
trial is converted in one call".
