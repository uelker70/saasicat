---
'@saasicat/nest': patch
'@saasicat/ui-vue': patch
'@saasicat/ui-vue-tenant': patch
---

An add-on is no longer sold beside a plan that already grants its features under their old name

Where a feature `replaces` another, the booking, the checkout offer and the plan change now compare
what the customer is granted, not the keys written in the version (`SC-BUN-102`). An add-on that runs
already keeps running until a plan change, a switch or the end of a trial weighs it; it then ends
with its unused rest credited.

To a customer, a newer version of a plan or an add-on that renames a feature no longer counts as
taking it away. One that brings more for a higher price can be taken at once instead of at the end
of the term, and one that changes nothing else is not offered. The preview of a plan change, the
offer of a newer version and the notice of a retirement name the feature by its new key, and the
rename neither as lost nor as gained; a retirement announced before the rename does so too, on the
customer's page and in its reminder. Publishing a version still compares the keys as written and
asks you to confirm.

A page that takes an offer can send the kind of offer it showed, as `class`. Where the kind changed
meanwhile, the switch is refused with `VERSION_OFFER_CHANGED` or `BUNDLE_VERSION_OFFER_CHANGED` and
the offer as it stands, instead of applying and charging at another time than the page said. The
shipped pages send it.

A checkout offer made before the update that names such an add-on is refused when it is concluded,
with `BUNDLE_ALREADY_COVERED`: the customer needs a new one without the add-on.

Without a `replaces` in your code, nothing changes.
