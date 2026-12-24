---
'@saasicat/nest': minor
---

A contract counts its discounts as the account does

A tenant whose subscription ended while a feature was withdrawn, and who came
back, was still charged less for the feature, month after month, although the
return had been shown at its full price. A return now costs what it shows. A
feature withdrawn after it reduces the price as before (`SC-PRIC-123`).

A promotion concluded beside a promo code, and named again later without the
code, came off twice a period. It comes off once (`SC-PRIC-138`).

A contract counted the reduction for a withdrawn feature for its whole period.
It counts the days without the feature, as the account does: 10 a month takes 5
off a month in which the feature is missing for half of it (`SC-PRIC-137`). A
price held for a plan or an add-on counts only where it is held.

The first run after the update books nothing for the time before. An
application that constructs `ContractAheadService`, `ContractRefreshService` or
`FeatureWithdrawalContractService` itself passes them a `DiscountsAsCharged`;
the upgrade guide names each argument.
