---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
---

The menu groups its pages, and a page is called what the menu calls it

The menu of the administration has five sections: Overview, Tenants, Billing,
Plans & add-ons and Operations. Billing is new and holds the invoices, the open
items and the unmatched payments. One section is open at a time, and a section
with a single entry is that entry, without a heading.

Several pages have a new name: Bundles is Add-ons, Discovery is Features,
Marketing catalog is Pricing page, Reconciliation is Unmatched payments,
Platform email is Email sender, Plans & versions is Plans, and Tenants is All
tenants. The German names changed with them. The title of a page is its name in
the menu now, in every language. Addresses, routes, capabilities and the form of
the manifest stay as they are.

- **Do this:** add `'billing'` where you pass `AdminLayout` a `sectionOrder`.
  Without it, Billing stands below the sections you name.
- **Do this:** where you wrote the name of a platform section, write its word:
  `overview`, `customers`, `billing`, `catalog` or `system`. This holds for
  `sectionOrder`, `standardPageNavSection`, `localItemsSection` and the
  `navSection` of a project page. `'Customers'`, `'Product catalog'` and
  `'System'` name no section of the platform any more; a page that names one
  stands in a section of its own.
- **Breaking:** the pages' own title keys are gone from the catalogue, such as
  `tenants.list.title` and `bundles.header.title`. Move an override to
  `nav.pages`, which names the menu entry and the title. The guide lists all of
  them.
- **Breaking:** `SaNavMessages` requires `sections.billing`, `projectPages` and
  `projectSections`. Only a catalogue you build whole has to add them; a
  language you add with `additionalLocales` shows the word of the language it is
  based on until you translate it.
- **Do this:** remove the title you hand to `PlatformEmailPage`,
  `EmailHistoryPage` or `UsersPage`, unless it is meant to differ from the menu.
- **Do this:** where you replace the page at `email-history`, claim
  `platform-email-history` as well. The menu opens that address, and
  `standardAdminChildren()` mounts the platform's page there now; before, the
  entry led nowhere.
- **Do this:** where `standardPageRoutes` moves `tenants` or `subscribers`,
  mount the page of a single record below that address as well. Links to a
  record lead there now.
- **Do this:** look through the tests that call a page by its name or click an
  entry of the menu, and take the new hash where your pipeline pins the one of
  the manifest.
- New: your own pages and sections can have a name in each language, under
  `nav.projectPages` and `nav.projectSections`.
- The dashboard's tiles for the platform's pages stand in the platform's order
  of the menu, your own pages after them. An order you give the menu does not
  reach the tiles. A tile leads where `standardPageRoutes` puts its page; it led
  to the default address before.
- An entry of the menu is also marked on the pages below its list, such as one
  tenant's.
- The refusals an operator reads say add-on, and unmatched payment, as the pages
  do. Their codes and fields are unchanged.

See "The menu groups its pages, and a page is called what the menu calls it" in
`docs/guides/upgrade-to-1.0.md`.
