---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/adapter-prisma': patch
'@saasicat/adapter-drizzle': patch
'@saasicat/persistence-testing': patch
---

A version switch leaves an add-on that ended as it is

A tenant who took a newer version of an add-on a moment after a run or another
tab had ended it was shown a server error, and in a trial the add-on stood ended
and on the new version at once. The switch is now written only while the
add-on's cancellation stands as it was read (`SC-BUN-091`): one that ended stays
ended, its credit stands, and the answer is `409 BUNDLE_VERSION_OFFER_CHANGED`
with no offer left. Where its cancellation moved in between and the version is
still offered, the answer is `409 SUBSCRIPTION_CHANGED`, and it can be taken
again. The early switch to a retirement's replacement and the run that makes a
switch at the end of a term are held to the same.

The contract of a change of plan, a booking, an end or a switch is composed
again where another writer replaced the contract in force first (`SC-CHG-034`),
so it no longer brings back an add-on that ended in between or names a plan the
subscription has left.

- For a `SubscriptionBundleRepository` of your own: `moveToVersion` and
  `scheduleVersion` are given `whileCancellation`, the cancellation the booking
  was read with. Write only while both moments of it still stand, and answer
  `null` otherwise. Both shipped adapters do; the persistence contract checks
  it.
- For a caller of `SubscriptionContractService.replaceActiveContract`: it no
  longer tries a second time by itself. Where the contract in force moved while
  it was being replaced, it is refused with `409 SUBSCRIPTION_CONTRACT_CHANGED`
  and nothing is written; compose the contract anew and call it again.

Composed through `SaaSiCatModule` with the shipped adapters, there is nothing to
do. The upgrade guide says what changes in "A version switch leaves an add-on
that ended as it is".
