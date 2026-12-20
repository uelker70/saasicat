---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A tenant confirming an amount is told the tax it is charged at

Every amount a tenant confirms is net. The preview of a plan change and of a
booking, the offer of a newer version, the early switch off a retired version,
the offers, early switches and undoing in the list of add-ons, and the terms of
coming back now name the tax of the tenant's own subscriber over the period the
invoice will cover: the treatment and the rate the tax adapter decides, the
file's rate where no adapter is bound, or that it is not decided yet and why
(`SC-PRIC-110`). The tenant's pages say it once beneath the amounts, one
sentence per kind of treatment: a reverse charge or a small business no longer
reads as "0 % VAT". Where confirming charges one invoice at once, nothing it is
reduced by stands on another invoice and the adapter decided a rate above 0, the
answer carries the gross due, which the invoice then totals to the cent
(`SC-PRIC-122`).

Where confirming would write a contract, a billing address with gaps or a
subscriber the tax adapter cannot treat is named as a blocker before the tenant
confirms, and the tenant's page keeps the confirmation shut and says which
fields to add, and where, or whom to ask (`SC-PRIC-112`). A tax adapter that
fails fails these answers, except the early switch in `GET billing/usage` and
the rows of `GET billing/subscription-bundles`, which leave the tax out and log
the failure.

- Breaking: a plan change and an onboarding for such a subscriber are refused
  with `400 PLAN_CHANGE_BLOCKED`, the refusal among its `blockers`, instead of
  `422 SUBSCRIBER_IDENTITY_INCOMPLETE` or `422 TAX_TREATMENT_NOT_SUPPORTED`.
  The return preview answers it as a blocker with `price: null` instead of 422.
- Breaking: an issue's `params` may hold a list (`missing`).
- Breaking for a catalogue of your own: `TenantPlanSectionI18n` adds
  `taxNoteByKind`, `taxNoteNet`, `taxNoteDetailsMissing`, `taxNoteDueGross`,
  `billingAddressIncomplete` and `returnPriceWithTax` and drops
  `returnPriceGross`; `PlanChangeWizardI18n` adds the tax notes and the billing
  details' names. `refusalMessage`, `issueSentence` and `returnRefused` take the
  catalogue instead of `issueMessages`, and `ReturnFormats` drops `intlLocale`.
- New: `QuotedTax`, `QuotedTaxView`, `QuotedTaxBlockersView` and
  `QuotedTaxRefusal` in `@saasicat/core`; `SubscriberService.quotedTaxFor`,
  `quotedTaxesFor`, `grossOfOneInvoice` and `refusalOfQuoted`;
  `AddOnListTaxService`; `VersionOfferShape` in `@saasicat/ui-vue`; an optional
  last argument of five services and of the add-on list's controller, which
  Nest injects.

A checkout page of your own should read the kind of `tax`, not its rate alone.
The upgrade guide lists every changed signature, in "A tenant confirming an
amount is told the tax it is charged at".
