---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
---

A retirement leaves out who has no contract

An active subscription without a contract was told "your plan costs 52 from 1
January" when its version was retired, and on that date the platform wrote a
contract nobody had agreed to and charged it. A retirement of a plan version or
of an add-on version now leaves such a subscription out and shows it to the
operator with the reason, "without a contract in force or ahead" (`SC-SUB-055`).
The moves ask again on the date, as does the run that makes an add-on's switch
taken for the end of its term: with no contract in force nothing is moved,
written or charged, the audit log says `no-contract` once, and the first run
after a contract is in force makes the step (`SC-BUN-092`). A trial is told and
moved as before.

For integrators:

- `RetirementSkipReason` and `BundleRetirementSkipReason` have a new member,
  `no-contract`. A page of your own that words every reason needs a sentence for
  it, and does not compile without one.
- Breaking only where you construct `VersionRetirementService`,
  `BundleVersionRetirementService` or one of the two reminder services by hand:
  without a `ContractsUnderRetirementService` as their last argument they reach
  every running subscription, as before. Nest injects it.
