---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A return after a subscription ended shows what it orders, and why it cannot

- What a tenant agrees to stands directly above the button that agrees to it,
  and the button is never in view without it: in "Subscribe again" and in the
  booking of an add-on (`SC-UI-031`). Where the window has room, the choice
  scrolls and the terms do not; on a phone or in a low window the dialog
  scrolls as one text that ends in the terms and the button, so a warning is
  read before it. "Subscribe again" names the plan and the rhythm there too.
- Everything on the page that shows what a return changes reads again by
  itself, without a reload: the plan and its add-ons, the account, the
  invoices, the state of the tenant, `useEntitlement` and `useTenantManifest`
  (`SC-UI-030`). The same holds after a change of the plan or of its version,
  after an add-on is booked, cancelled, taken back or moved to another
  version, and after a cancellation, an end at once and a payment, so a
  feature just bought is in the menu. What is shown stays until the new answer
  is there. `addBundle`, `cancelBundle` and `reactivateBundle` of
  `useTenantBilling` read the usage again with the add-ons, so a page that
  called `reload()` after them can drop the call. A store or a page of your
  own joins in with `onTenantAccessChanged` and `announceTenantAccessChanged`
  from `@saasicat/ui-vue`.
- A tenant whose old contract still runs after its subscription ended is told
  so before it confirms, with whom to ask, where it was told after confirming
  that something had changed (`SC-CANC-036`). The preview and the route answer
  `TENANT_RETURN_CONTRACT_STILL_RUNNING`, whose message names the contract to
  end; `GET billing/access` answers `mayReturn: false` with the new
  `returnRefusal`. A contract concluded at the same time keeps
  `SUBSCRIPTION_CONTRACT_CHANGED`.
- Fixed: a failed request of the tenant's pages shows a sentence from the
  catalogue, never the text of a proxy's error page or a line of JSON, and no
  longer "body stream already read". `useTenantBilling` throws an `AdminError`
  for an answer that is not JSON, as the other composables do. The bulk
  publish of the administration names a failed entry by its status and the
  server's sentence.
