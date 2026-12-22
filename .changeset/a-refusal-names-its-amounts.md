---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A refusal names its amounts in their currency

A refusal that named an amount carried it as a bare number, so the
administration said a line of an invoice is owed "below the 19 it stands at" —
no currency, and not written the way the page writes every other amount. Such a
refusal now carries its currency in `params.currency` and names its amounts in
`moneyParams`, beside `dayParams`; the administration and the tenant's pages
write each of them as they write money, in that currency (`SC-UI-033`). The
server's own sentence names each amount to the cent with its currency:
`19.00 EUR`.

For integrators:

- The codes that name an amount: `SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF`,
  `SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED`,
  `SUBSCRIPTION_INVOICE_LINE_OWED_INVALID`,
  `SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT`,
  `SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT`,
  `FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE`,
  `SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP` and
  `SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE`. A screen of your own writes them
  with `writeMoneyParams` from `@saasicat/core`.
- Breaking: `params.open` of `SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT` is a number
  instead of the text `'5.00'`, and `refusalMessage`, `hookFailureMessage` and
  `returnRefused` in `@saasicat/ui-vue-tenant` require your `formatCurrency`.

Step 8 of "An invoice nobody will pay is written off" in the upgrade guide.
