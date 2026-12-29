---
'@saasicat/core': minor
'@saasicat/adapter-prisma': patch
'@saasicat/nest': patch
'@saasicat/ui-vue': patch
---

Pass over a promotion whose stored value is damaged, and name it

A promotion whose value in the database is none its type can take applies to nothing and stops
nothing else (`SC-MKT-041`). A stored value is now read by the rule it is saved by. Until now a word
or an empty value there made the price page, every checkout offer and the list in the administration
fail, a broken introductory price hid the promotion that would have applied next, and free months
stored as 0 showed a price of 0 that was then charged in full. The administration marks the
promotion, says how to set the value anew, and shows why a change to a promotion was refused.

**A promotion saved before `1.0.0-rc.21`, when values were not checked yet, can stop lowering a
price**: an introductory price stored as text or below 0, or a number of months that is not whole.
The upgrade guide has a query that finds them. A percentage above 100 takes the whole price as
before.

The fields of a promotion save once the typing pauses or the field is left instead of with every
key, and an emptied number or day saves nothing.

`PromotionRow.value` is `null` for such a promotion, so an application that reads `value` itself has
to say what it does then; the compiler names the places. `promotionValueOf` in `@saasicat/core`
answers a value where its type can take it.

A change that lifts a promotion's restriction to languages is written in one transaction with the
rest of the change.
