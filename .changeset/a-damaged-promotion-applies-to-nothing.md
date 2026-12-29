---
'@saasicat/core': minor
'@saasicat/adapter-prisma': patch
'@saasicat/nest': patch
'@saasicat/ui-vue': patch
---

Pass over a promotion whose stored value is damaged, and name it

A promotion whose value in the database is none its type can take applies to nothing and stops
nothing else (`SC-MKT-041`). Such a value can only come from a write past the platform. Until now a
word or an empty value there made the price page, every checkout offer and the list in the
administration fail, and a broken introductory price hid the promotion that would have applied next.
The administration now marks the promotion and says how to set the value anew.

`PromotionRow.value` is `null` for such a promotion, so an application that reads `value` itself has
to say what it does then; the compiler names the places. `promotionValueOf` in `@saasicat/core`
answers whether a stored value is one its type can take.

A change that lifts a promotion's restriction to languages is written in one transaction with the
rest of the change.
