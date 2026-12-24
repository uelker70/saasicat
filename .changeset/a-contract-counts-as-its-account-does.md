---
'@saasicat/nest': minor
'@saasicat/ui-vue-tenant': minor
---

A contract counts its discounts as the account does

A tenant whose subscription ended while a feature was withdrawn, and who came
back, was still charged less for the feature, month after month, although the
return had been shown at its full price. A return now costs what it shows. A
feature withdrawn after it reduces the price as before (`SC-PRIC-123`).

Such a tenant was also told that it pays less, and could end the new
subscription at once because of the earlier withdrawal. It can no longer. The
dialog it subscribes again through says beside the price which features of the
plan are withdrawn, from when, until when and why (`SC-CAT-018`).

A promotion concluded beside a promo code, and named again later without the
code, came off twice a period. It comes off once (`SC-PRIC-138`).

A tenant whose promo code ran, and who accepted an offer that names the code
again beside a new promotion, was not given the promotion while the code ran. It
is taken off from the next period on, as an entry of its own: its `sourceRef` is
the promotion's id where the code already names an entry of that period.

A contract counted the reduction for a withdrawn feature for its whole period.
It counts the days without the feature, as the account does: 10 a month takes 5
off a month in which the feature is missing for half of it (`SC-PRIC-137`). A
price held for a plan or an add-on counts only where it is held.

The first run after the update books nothing for the time before. An
application that constructs `ContractAheadService`, `ContractRefreshService` or
`FeatureWithdrawalContractService` itself passes them a `DiscountsAsCharged`,
and `EndAtOnceService` the contracts and the recorded ends; the upgrade guide
names each argument.
