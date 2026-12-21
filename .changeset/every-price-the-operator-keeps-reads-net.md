---
'@saasicat/ui-vue': patch
---

The administration labels every price the operator keeps as net: a plan version's price, an
add-on's monthly and yearly price, and a promotion's fixed amount and intro price read "(netto)" in
German and "(net)" in English. They always were net prices, and tax is added on the invoice; the
fields now say so. An application that overrides these texts keeps its own wording.
