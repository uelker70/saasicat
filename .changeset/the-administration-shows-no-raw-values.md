---
'@saasicat/ui-vue': minor
---

The administration shows no raw values, and some of its messages are gone

Promo codes, subscriptions, users and features are described in words where `PERCENT`, `ACTIVE` or
JSON stood. The page of a promo code lists its settings and its statistics.

**Every price stands in the currency of your settings.** The pages and forms for plans, add-ons and
promo codes wrote "€", whatever currency `config/saas.yaml` names.

**Look at the options you pass to `PromoCodeDetailPage`.** Without `editPlans` it lists the plans of
a code by their keys, and `redemptionsColumns` of your own show the state of a redemption as you
write it.

**Breaking, if you word the administration yourself:**

- Messages no page shows are gone from `SaMessages`, such as `common.apply` and `users.errorAction`,
  and some have a successor under another key.
- New messages are required where you build a whole catalogue. A language you add with
  `additionalLocales` needs none of them.
- An object of your own in place of `createSuperAdminI18n()` must have `messagesFor(locale)`.

**Breaking, if you call `formatCurrency`:** the language and the currency are required, and it no longer
assumes euro. `useInstallationCurrency()` is new and writes a price in the currency of your settings.

**Breaking, if your promo codes carry fields of your own:** `PromoCodeDetailPage` printed them as JSON
and leaves them out now. Show them in its slots `config` and `stats`.

The upgrade guide lists every key, under "The texts of the administration are worded anew".
