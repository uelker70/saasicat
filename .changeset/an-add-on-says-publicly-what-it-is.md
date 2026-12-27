---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/ui-vue': patch
---

An add-on's description and its translations are on the pricing page

**What stands in the field "Description" of an add-on becomes public.** If you noted anything internal
there, or in its translations, take it out before you update: it is answered to anybody, without a
login, while a version with "Offer publicly" chosen is on sale. The upgrade guide has a query that
lists the texts, under "An add-on's description and translations are on the pricing page" in
`docs/guides/upgrade-to-1.0.md`.

`GET public/marketing-catalog` left the description of an add-on empty and named it in the default
language on every page, unless a marketing entry said otherwise, which the administration cannot
write for an add-on. It now answers what the operator wrote at the add-on, in the language asked for
where it is translated (`SC-MKT-038`). A marketing entry in that language still comes first; one in
the default language alone now stands behind the add-on's translation. Asked for a past or coming day
(`?asOf=`), the catalogue answers these texts only for an add-on it also shows today.

The administration says below the field that the text is public. `@saasicat/core` adds
`translatedText`.
