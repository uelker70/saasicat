---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A returning tenant reads what its first invoice asks

A tenant that had paid 49.00 for October, ended on the 14th and came back on the
15th on a plan at 59.00 read 59.00 and was invoiced 32.13. The dialog it
subscribes again in now says what is due today, 32.13, and why: the unused rest
of the period already charged, 26.87 for 17 of 31 days, is set off
(`SC-PRIC-120`). With the tax decided it names the gross as well, 38.23 at 19 %,
which is the total of that invoice (`SC-PRIC-122`).

- A lower plan or a shorter rhythm waits for the period already charged to end,
  as a plan change to it does, and the tenant is told from which day every plan
  is open again (`SC-PRIC-121`). Before, 7.87 of that rest was lost on a plan at
  19.00 without a word. Where the old plan is no longer sold, every plan is open,
  and the dialog names the amount that lapses before the tenant confirms.
- Where the amount moved since the page showed it, at midnight for instance, the
  return is refused and the dialog shows the new amount to confirm. The amount
  compared is charged in the same step, so an operator cancelling the old
  invoice at that moment cannot come between the two.
- A price reduction that counted for days after the return is charged again for
  those days on an invoice of its own. The dialog, the checkout offer and the
  preview of a plan change into a longer rhythm name that amount, and the plan
  change what is left of a discount, credited the same way (`SC-PRIC-124`).
- A tenant that subscribes again after its subscription ended no longer gets
  what was left of a discount code of the ended subscription: neither off a new
  year, nor month by month where the new subscription began at the moment the old
  one ended. A discount of the new agreement applies as before, and a change of
  plan keeps the code (`SC-PRIC-123`).
- A discount on a first invoice takes off at most what the rest set off leaves;
  before, the invoice could fall below nothing.
- A change from one plan that is not marketed to another starts at once where the
  other stands later in the catalogue. Before, it counted as a lower plan and
  waited for the end of the term.
- On a phone the tenant's dialogs take the whole window, so that everything a
  button agrees to stays in view beside it.

For integrators:

- Breaking: `CheckoutOfferService.conclude` and `addOnsBesideFor` may refuse with
  `409 TENANT_RETURN_CHARGED_PERIOD_RUNS` for a tenant whose subscription ended
  inside a period already charged. The figures `addOnsBesideFor` answers count
  the first period from the moment the contract takes effect; open that window
  in `within`.
- Breaking for a store of your own, and for an override of a shipped one:
  `SubscriptionBundleRepository.listBySubscription`,
  `SubscriptionNoticeRepository.listForSubscription` and
  `FeatureWithdrawalRepository.list` take `tx?` and read on it. The compiler does
  not name a method that leaves it off.
- Breaking for a catalogue written whole: seven keys in `TenantPlanSectionI18n`,
  two in `PlanChangeWizardI18n`, and the sentences of the two new codes.
- New: `dueNet`, `proration`, `earlierContractNet` and `dueGross` in the preview
  of a return, `expectedDueNet` in its confirmation, `proration` and
  `earlierContractNet` in the answer of `addOnsBesideFor`, and
  `earlierContractNet` in the preview of a plan change.

The upgrade guide lists every step, in "A returning tenant reads what its first
invoice asks".
