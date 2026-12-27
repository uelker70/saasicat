---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/ui-vue': patch
---

The preview of the pricing page shows what prospects see

The page of the administration writes its prices in the currency your installation names, where "€"
was fixed. Its preview shows the badge and the fine print of a promotion as the public catalogue
does.

**A promotion's missing text is filled in one by one.** Where a language has only one of badge and
fine print, `GET public/marketing-catalog` takes the other from the German text. A checkout offer
carries the badge only, and takes a missing one the same way. Before, the German texts stood in only
where nothing was entered for the language. Look once at promotions you wrote in several languages.

Deleting a promotion asks in a dialog of the administration and says why where the server refuses.
Creating one that is refused says so too. Both editing tabs fit a phone.

`@saasicat/core` adds `promotionTextsFor` and `PROMOTION_FALLBACK_LOCALE`.
