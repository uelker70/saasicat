---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/invoice-zugferd': patch
---

A contract line the platform writes itself reads in German and in English

A discount line, a price held until a day, an add-on a plan now includes and a
reduction while a feature is withdrawn were called something in English only, on
a confirmation and an invoice that are German with English beside it. Their
titles now carry both languages, German first (`SC-LANG-014`).

The line of a promo code says what the code grants, where it read `25 % once`:
"Promo code SPRING26: 25% discount for the first 3 months", after the same in
German. Where a promotion and a code both take something off, the title names
both; a promotion alone is called by its badge.

A promotion without a badge no longer shows a customer its internal label
(`SC-MKT-035`): its line reads "Promotional discount", after the same in German,
and the `label` of its snapshot on the checkout offer is empty. An application
that composes a text of its own from that `label` should expect it empty.

There is nothing to do. A line written before keeps its title. If you recognise
one of these lines, go by its `metadata.source`, not by its title; an
application that rewrote the title of the discount line itself may stop doing
so. `@saasicat/core` exports what the titles are written with, `bilingual` and
`dayOnDocument`, for a document of your own.
