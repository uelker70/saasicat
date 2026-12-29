---
title: The public catalogue, checkout and contracts
---

What a prospective customer sees before they buy, and what happens between choosing and owning.
The single idea running through it: the offer is frozen before money is involved, so what somebody
saw is what they get, and a catalogue edit in between cannot change it.

### SC-MKT-001 — A pricing page reads the published catalogue rather than computing prices

🟢 There is one place prices are decided, and the page is not it.

_Source:_ `docs/explanation/architecture.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/public-catalog-controller.test.js`
    - listPlans returns only marketed plans in the generic format
    - a plan published after the controller was built is listed at once, and a retired one is gone
    - a plan sold by negotiation is left out even when a figure is on file
    - listFeatureRegistry returns the injected registry 1:1 without a CatalogEntry repo
    - listFeatureRegistry overlays the DB icon over the static registry icon (#13)
    - listBundles returns requiresFeatures from the FeatureCatalogEntries (#35)
    - listBundles without a CatalogEntry repo: requiresFeatures stays empty (graceful)
    - what /billing/plans and /billing/bundles call a feature that was replaced
        - a plan names it by the new name, and keeps one planned only
        - a plan keeps the old name while the new feature is planned only
        - an add-on names it by the new name and needs what the new feature needs
        - an add-on that holds what it needs under the old name needs nothing more
        - an add-on that names one planned only still needs it
        - ${what}: an add-on is listed by the names its version holds

<!-- END proof -->

### SC-MKT-002 — Only plans an operator marked as marketed appear in self-service

🟢 A negotiated plan is not something a stranger can select for themselves.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/configurator-catalog-builder.test.js`
    - ConfiguratorCatalogBuilder
        - maps marketed live PlanVersions onto models (incl. quota normalization)
        - plan without a marketing entry is hidden
- `packages/nest/tests/registration-service.test.js`
    - listPublicPlans() passes the plan list through

<!-- END proof -->

### SC-MKT-003 — A plan or add-on with no marketing entry, or one marked hidden, is not shown

🔵 _(Superseded on 2026-12-27 by `SC-MKT-037`.)_ Publishing a version and advertising it are two
acts.

_Source:_ release 1.0.0-rc.6

### SC-MKT-037 — A pricing page shows a plan by its marketing entry, an add-on by its version's mark

🟢 Publishing a version and advertising it are two acts. A plan is advertised by a marketing entry
and is not shown without one. An add-on needs none: its version says itself whether it is offered
publicly, and one that is not is left out. A marketing entry marked hidden hides either of them in
its language, and in every language that has no entry of its own and falls back to it. A draft, a
deleted add-on, and a version that is not on sale on the day the catalogue is read for are not shown.

This holds for `GET public/marketing-catalog`. Where it stops: `GET billing/bundles`, which a
tenant's own add-on page reads, lists every add-on on sale, offered publicly or not. It leaves out the
description written at the add-on, and passes on a marketing entry in the language asked for as it is
written, one marked hidden too.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/configurator-catalog-builder.test.js`
    - ConfiguratorCatalogBuilder
        - plan without a marketing entry is hidden
- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - PublicMarketingCatalogService — Bundles
        - getCatalog filters out non-marketed bundles
    - what an operator writes at an add-on that is not offered
        - ${what} is nowhere in the catalogue
        - that has only a draft is nowhere in the catalogue
        - that was deleted is nowhere in the catalogue
        - that an entry hides is nowhere in the catalogue, translated or not
        - that an entry hides in one language is hidden in that one
    - a plan is shown with a marketing entry, and hidden by one that says so

<!-- END proof -->

### SC-MKT-004 — Marketing text belongs to one version and one language

🟢 So a price change and a wording change are separate acts, and a translation cannot silently
describe an offer that is no longer current. There is exactly one entry per version and language.

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/marketing-projections-service.test.js`
    - MarketingProjectionsService — master data operations
        - create creates a MarketingProjection (default locale=de)
        - create sets marketing defaults (visible, badge, trial)
        - update changes top features, badge and trial
        - create throws 409 on duplicate creation (same Target+Locale)
        - create accepts multiple locales per target
        - update changes required and marketing fields
        - delete removes the row
        - list filters by targetType + locale
        - getById throws 404 for missing ID

<!-- END proof -->

### SC-MKT-005 — Marketing text falls back to the default language rather than appearing empty

🟢

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - PublicMarketingCatalogService — Bundles
        - i18n: falls back to DE projection when locale is missing

<!-- END proof -->

### SC-MKT-038 — An add-on's name and description on a pricing page are in the reader's language first

🟢 What the operator writes at an add-on, and its translations, is what the public catalogue shows
where nobody wrote a marketing entry for it. Name and description are looked up apart from each
other, each in this order: the marketing entry in the language asked for, the add-on's translation
into it, the marketing entry in the default language, the add-on's own text. So a text in the
reader's language comes before any other, and a translated name does not take a missing description
with it. A description is empty where none is written in either language.

They are public only through a card the catalogue shows (`SC-MKT-037`), and the administration says
below the field that the description is. Nothing else kept at the add-on is on the card, such as the
note on what a version changed. Anybody may ask the catalogue for a past or coming day; for an add-on
that today's catalogue does not show, that answers its name in the default language and what a
marketing entry says, but neither its description nor its translations. Where it stops: a checkout
offer, a contract and an invoice name the add-on in the default language, as the operator wrote it.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - the name and the description of an add-on
        - a prospect reads ${what}
        - an add-on nobody described has an empty description, in every language
        - the price tag stays that of the entry shown, whichever text stands beside it
        - are read with the add-ons, and only a day asked for reads what is on sale now
    - what an operator writes at an add-on, asked for by a day
        - is not answered for ${what}
        - is answered for any day while the add-on is offered today
        - is not answered through the route, whose ?asOf= anybody may set
        - leaves the entry of the version of that day, which is written for it
    - the card of an add-on names nothing else the operator keeps at it
- `packages/ui-vue/tests/component/the-add-ons-page-says-what-is-true.test.ts`
    - that the description is public
        - is said below its field, naming the switch as the version does (${locale})
        - is said where an add-on is created, and where that is turned off (${locale})

<!-- END proof -->

### SC-MKT-006 — Marketing edits take effect at once and are not versioned

🟢 They govern what the public catalogue displays, never what a running subscription is owed, so
there is nothing for them to rewrite.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/marketing-projections-service.test.js`
    - MarketingProjectionsService — master data operations
        - create creates a MarketingProjection (default locale=de)
        - create sets marketing defaults (visible, badge, trial)
        - update changes top features, badge and trial
        - create throws 409 on duplicate creation (same Target+Locale)
        - create accepts multiple locales per target
        - update changes required and marketing fields
        - delete removes the row
        - list filters by targetType + locale
        - getById throws 404 for missing ID

<!-- END proof -->

### SC-MKT-007 — Which languages the catalogue is published in is an operator's choice

🟢 Made on the marketing screen, from the pool the installation declared, not in a deployment.

_Source:_ #217 · `docs/reference/options.md`

### SC-MKT-008 — An installation has exactly one set of marketing settings

🟢 A convention resting on a default does not hold against a caller that supplies the value, so it is
a constraint rather than a habit.

_Source:_ `docs/explanation/data-model.md` · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/marketing-projections-service.test.js`
    - MarketingProjectionsService — master data operations
        - create creates a MarketingProjection (default locale=de)
        - create sets marketing defaults (visible, badge, trial)
        - update changes top features, badge and trial
        - create throws 409 on duplicate creation (same Target+Locale)
        - create accepts multiple locales per target
        - update changes required and marketing fields
        - delete removes the row
        - list filters by targetType + locale
        - getById throws 404 for missing ID

<!-- END proof -->

### SC-MKT-009 — At most one plan is marked as the recommended one

🔵 _(Superseded on 2026-08-31 by `SC-MKT-022`.)_

_Source:_ `docs/reference/options.md`

### SC-MKT-022 — A catalogue offers at most one recommended plan, and the language decides which

🟢 The mark belongs to a projection, and a projection belongs to one plan version and one language,
so no single row can keep this promise: two rows in the same language can carry it, and one carried
in the default language reaches another language through the fallback that fills in a missing
translation. The catalogue is where all three — the live versions, the language asked for, and the
fallback — are known at once, so that is where it is decided. A row written for the language that
was asked for wins over one inherited from the default; failing that, the first plan the catalogue
offers. The others keep their card and lose the mark.

_Source:_ #255

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/recommended-plan.test.js`
    - keepOneRecommended
        - one is left alone
        - none stays none, and the answer is null
        - a row written for the language beats one inherited from the default
        - and it wins from anywhere in the list, not only from the front
        - with none written for the language, the first the caller offers wins
        - with every one written for it, the first still wins
        - a plan that is not recommended is never made one
        - an empty catalogue answers null rather than throwing
        - only the mark is touched — every card stays
- `packages/nest/tests/marketing-projections-service.test.js`
    - MarketingProjectionsService — the recommended mark is not decided here
        - a second recommended projection in the same language is accepted
        - and so is recommending one by edit while another already is
- `packages/nest/tests/public-marketing-catalog-plans-pricetag.test.js`
    - PublicMarketingCatalogService — the recommended plan
        - one is one
        - a plan reaching the page through the fallback loses to one written for the language
        - two rows in the same language leave the one the catalogue offers first
        - the one that loses the mark keeps its card
        - a catalogue that recommends nothing recommends nothing
        - a single fallback row still recommends its plan

<!-- END proof -->

### SC-MKT-010 — Exactly one promotion applies to a given plan, language and rhythm

🟢 Where several overlap, the operator's priority decides, and a promotion tied to a code is not
shown as a public one. A promotion runs to the end of its last day, and never pushes a price below
zero.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-promotion-lowers-a-price-and-nothing-else.test.js`
    - applyPromo keeps a price between 0 and the price it is applied to
        - bounded: ${what}
        - what the result says it takes off is what it takes off
        - ${what} takes nothing off, so it is no promotion there
    - the promotion a price carries
        - is the active one for the key, with what it makes of the price
        - is none for ${what}
- `packages/core/tests/promotion-helpers.test.js`
    - pickActivePromo
        - highest priority wins on overlap
        - onlyLocales filters
        - billingCycle filters
        - requiresCoupon promotions are not selected automatically
        - non-matching plan → null
        - targetType filters bundle promotions separately from plan promotions
        - a damaged promotion is passed over, whatever its priority
- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - PublicMarketingCatalogService — Bundles
        - a promotion the price it meets cannot bear › a percentage above 100 shows the add-on free,
          never at a negative price
        - a promotion the price it meets cannot bear › an intro price above the price shows no
          promotion at all

<!-- END proof -->

### SC-MKT-026 — A promotion is saved only with a value its type can take

🟢 💰 A percentage above 0 and at most 100, an amount above 0, an intro price of at least 0 for a
whole number of months, a whole number of free months — on creating a promotion and on changing
one, where a change of type alone meets the value already stored. Whether an intro price or an
amount fits a line depends on the price it meets, which differs per plan and rhythm, so that bound
is held where the promotion is applied (`SC-MKT-010`).

_Source:_ #311

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/integration/an-import-and-a-promotion-are-written-whole.integration.test.js`
    - a promotion in the database
        - of type ${type} is read with the value it was written with
- `packages/nest/tests/a-promotion-takes-a-value-its-type-can-take.test.js`
    - creating a promotion
        - a ${type} of ${JSON.stringify(value)} is refused, and nothing is stored
        - a ${type} of ${JSON.stringify(value)} is saved
    - changing a promotion
        - a value its type does not take is refused, and the stored one stays
        - a change of type alone meets the value already stored
        - a ${field} sent as null is judged as null, not as the one stored, and nothing is written
        - a change of both to a pair that fits is saved
        - a change of another field leaves a valid value alone
    - a promotion whose stored value is damaged
        - takes a new value
        - keeps no other change while its value is damaged
        - is deleted

<!-- END proof -->

### SC-MKT-041 — A promotion whose stored value is damaged applies to nothing and stops nothing else

🟢 💰 A stored value is damaged where saving it would be refused (`SC-MKT-026`): written to the
database past the platform, or saved before values were checked. A percentage above 100 is the
exception: it takes the whole price and no more (`SC-MKT-010`). No price is worked out from it, the
price page and a checkout offer go on without that promotion, and the next one by priority applies
in its place. The administration names it in the list, where a new value or its deletion settles it.

_Source:_ #584

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/integration/an-import-and-a-promotion-are-written-whole.integration.test.js`
    - a promotion in the database
        - with a damaged value is listed as damaged, hides no other, and is corrected or deleted
- `packages/core/tests/promotion-helpers.test.js`
    - pickActivePromo
        - a damaged promotion is passed over, whatever its priority
    - promotionValueOf
        - ${type} holds ${JSON.stringify(value)}
        - ${type} does not hold ${JSON.stringify(value) ?? value}
- `packages/nest/tests/a-promotion-takes-a-value-its-type-can-take.test.js`
    - a promotion whose stored value is damaged
        - takes a new value
        - keeps no other change while its value is damaged
        - is deleted
- `packages/ui-vue/tests/component/a-promotion-shows-its-days-as-the-reader-writes-them.test.ts`
    - a promotion whose stored value is damaged
        - says so in ${locale} and offers no field that would save a part of a value
        - gets a value of its type by choosing the type again
        - shows why another change to it was refused

<!-- END proof -->

### SC-MKT-011 — The public catalogue shows base prices only

🔵 _(Superseded on 2026-11-18 by `SC-MKT-030`.)_ A visitor has no plan, so a price that exists only
as an override for one plan cannot be shown there, and an add-on priced that way reads as having no
public price rather than as free.

_Source:_ #234

### SC-MKT-030 — The public catalogue names an add-on's price per plan, as its contract takes it

🟢 💰 A prospect chooses a plan and add-ons from the public marketing catalogue
(`GET public/marketing-catalog`), and what it is shown for an add-on is what the contract and the
invoice of that choice say: for each plan of the catalogue the add-on can be booked with, the price
the add-on carries for that plan, the plan's override where there is one, in the plan's rhythm,
and the promotion on that price. An add-on priced only through one plan's override is offered for
that plan. Where an add-on cannot be had beside a plan in a rhythm, the catalogue names no price
there rather than one, or zero, that no booking would take. The add-on's own price stays beside
these, for a page that reads only that.

_Source:_ #525

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-catalogue-quotes-what-the-contract-takes.test.js`
    - every price the public catalogue names for an add-on
        - is the list price a sign-up concluding that choice puts into its contract
        - is, after its promotion, what that sign-up is charged
        - is what a tenant on that plan is quoted for booking it
        - is missing exactly where a sign-up and a booking are both refused
    - what the catalogue names, case by case
        - an add-on priced for one plan names that price for it, and the base price beside it
        - names the plans in the order the catalogue lists them
        - an add-on with no base price is still offered, for the plan that prices it
        - an override that takes a rhythm away says so with null, never with 0
        - a plan not sold in a rhythm has no add-on price in it
        - a restricted add-on names only the marketed plans it may be booked with
- `examples/notesapp/tests/the-notes-app-charges-what-its-catalogue-quotes.test.mjs`
    - the notes app's contract, beside its public catalogue
        - writes each add-on's line at the price the catalogue names beside the plan
        - takes a plan's override, not the add-on's own price, where the seed sets one
        - refuses a booking the catalogue names no price for, rather than writing 0

<!-- END proof -->

### SC-MKT-040 — The public catalogue names a feature as it is granted today

🟢 A plan or an add-on on sale may still hold a feature under the name it had when its version was
written. `/billing/plans`, `/billing/bundles` and the marketing catalogue name it by the ones that
replaced it, each once, on the terms of `SC-MKT-039`. What they say an add-on lacks is what an offer
of that add-on is refused for where neither the plan nor another add-on brings it, so a sign-up page
that marks an add-on as unavailable and the offer agree.

Where it stops: a feature that a plan or an add-on advertises as planned only is named with it and
supplies nothing, so another add-on that needs it looks available beside it and is refused by the
offer alone. The top features an operator writes for a plan keep the key and the words given there,
and rows an application builds itself keep its keys. A contract keeps the names it was concluded
under.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-feature-is-named-as-it-is-granted.test.js`
    - the names a catalogue shows features by
        - ${what}: named as granted, and the same when named again
- `packages/nest/tests/public-catalog-controller.test.js`
    - what /billing/plans and /billing/bundles call a feature that was replaced
        - a plan names it by the new name, and keeps one planned only
        - a plan keeps the old name while the new feature is planned only
        - an add-on names it by the new name and needs what the new feature needs
        - an add-on that holds what it needs under the old name needs nothing more
        - an add-on that names one planned only still needs it
        - ${what}: an add-on is listed by the names its version holds
- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - what the marketing catalogue calls a feature that was replaced
        - a plan and its row of the comparison carry the new name and its label
        - a plan ${what}
        - an add-on ${what}
- `packages/nest/tests/saasicat-module.test.js`
    - SaaSiCatModule.forRoot
        - an application that only sells knows what its code replaced, with no entitlements to ask
    - what a plan grants where the plan catalogue alone decides
        - ${what}: granted ${granted.join(' and ')}
        - in a composed application the default guard opens what the public catalogue names
- `packages/nest/tests/the-catalogue-quotes-what-the-contract-takes.test.js`
    - an add-on the catalogue marks as lacking a feature, and the offer of it
        - agree for every plan with every add-on, alone and beside another
        - read alike in the marketing catalogue and in /billing/plans and /billing/bundles
        - agree where the successor is marked as planned only by ${who}: ${state}
        - differ where the plan itself lacks something: no offer of it is made
        - an add-on the plan holds whole is included on the page, and refused as covered
        - an add-on the plan holds under another name is included on the page, and refused as
          covered
        - of two add-ons that bring one feature under two names, the page and the offer keep the
          same one
        - differ over a feature a plan names as planned only: the offer alone refuses
        - differ over a feature an add-on names as planned only: the offer alone refuses

<!-- END proof -->

### SC-MKT-012 — The public catalogue answers even when something behind it is unavailable

🟢 It falls back to what it can still say rather than failing, because it is the page a prospective
customer meets first and it requires no account.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/public-catalog-controller.test.js`
    - listPlans returns only marketed plans in the generic format
    - a plan published after the controller was built is listed at once, and a retired one is gone
    - a plan sold by negotiation is left out even when a figure is on file
    - listFeatureRegistry returns the injected registry 1:1 without a CatalogEntry repo
    - listFeatureRegistry overlays the DB icon over the static registry icon (#13)
    - listBundles returns requiresFeatures from the FeatureCatalogEntries (#35)
    - listBundles without a CatalogEntry repo: requiresFeatures stays empty (graceful)
    - what /billing/plans and /billing/bundles call a feature that was replaced
        - a plan names it by the new name, and keeps one planned only
        - a plan keeps the old name while the new feature is planned only
        - an add-on names it by the new name and needs what the new feature needs
        - an add-on that holds what it needs under the old name needs nothing more
        - an add-on that names one planned only still needs it
        - ${what}: an add-on is listed by the names its version holds
- `packages/nest/tests/public-route.test.js`
    - SaaSiCat public route metadata
        - ${controller.name} is recognized by global auth guards
        - unmarked controllers stay protected

<!-- END proof -->

### SC-MKT-013 — What a customer selected is frozen into an offer before it becomes a contract

🟢 💰 With an expiry date that runs to the end of its last day. What they saw is what they buy.

_Source:_ `docs/explanation/concepts.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/checkout-offer-service.test.js`
    - CheckoutOfferService
        - create creates an open offer with a frozen plan line
        - update adds an add-on and prices the offer again
        - every selected bundle version carries its own frozen line
        - a promo code becomes a negative discount line, and removing it removes the line
        - consume freezes the offer
        - consume blocks a bundle version that went off sale after the offer was made
        - consume blocks an add-on deleted after the offer was made
        - consume refuses an offer naming two versions of one add-on, for that reason
        - an offer ${state} is refused, asked to be ${action}
        - getById throws for an unknown offer

<!-- END proof -->

### SC-MKT-014 — An offer that has expired or been used cannot become a contract

🟢 Nor can it be changed once it has been used.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/checkout-offer-service.test.js`
    - CheckoutOfferService
        - create creates an open offer with a frozen plan line
        - update adds an add-on and prices the offer again
        - every selected bundle version carries its own frozen line
        - a promo code becomes a negative discount line, and removing it removes the line
        - consume freezes the offer
        - consume blocks a bundle version that went off sale after the offer was made
        - consume blocks an add-on deleted after the offer was made
        - consume refuses an offer naming two versions of one add-on, for that reason
        - an offer ${state} is refused, asked to be ${action}
        - getById throws for an unknown offer

<!-- END proof -->

### SC-MKT-015 — An offer whose selection does not cover its own dependencies is refused

🔵 _(Superseded on 2026-12-27 by `SC-MKT-039`.)_ If a chosen feature needs another one, the plan and
the selected add-ons together have to supply it. A customer is not sold a combination that cannot
work.

_Source:_ `docs/reference/error-codes.md`

### SC-MKT-039 — An offer whose selection is not granted what it needs is refused

🟢 If a chosen feature needs another one, the plan and the selected add-ons together have to supply
it. A customer is not sold a combination that cannot work.

What counts is what the selection is granted as: a feature that was replaced counts as the ones that
replaced it, once every one of them has code or was itself replaced by ones that have, and as itself
until then; one marked as planned only supplies nothing. So a plan still on sale under the old name
of a feature carries an add-on that needs the new one, and a selection under an old name is refused
for what the new one needs. What was agreed for one tenant alone does not count here.

_Source:_ `docs/reference/error-codes.md`, #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/checkout-offer-service.test.js`
    - CheckoutOfferService — requires validation (#35 P6)
        - create throws 422 CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED for uncovered requires
        - create accepts when a second bundle covers the requires
        - create accepts when the plan covers the requires
        - update validates the changed bundle selection against requires
        - without a CatalogEntryRepository no validation happens (graceful)
    - an offer counts a feature that was replaced as what it is granted as
        - ${what}: offered at ${monthlyNet} a month
        - ${what}: refused, naming it
- `packages/nest/tests/saasicat-module.test.js`
    - SaaSiCatModule.forRoot
        - an application that only sells knows what its code replaced, with no entitlements to ask
- `packages/nest/tests/the-catalogue-quotes-what-the-contract-takes.test.js`
    - an add-on the catalogue marks as lacking a feature, and the offer of it
        - agree for every plan with every add-on, alone and beside another
        - read alike in the marketing catalogue and in /billing/plans and /billing/bundles
        - agree where the successor is marked as planned only by ${who}: ${state}
        - differ where the plan itself lacks something: no offer of it is made
        - an add-on the plan holds whole is included on the page, and refused as covered
        - an add-on the plan holds under another name is included on the page, and refused as
          covered
        - of two add-ons that bring one feature under two names, the page and the offer keep the
          same one
        - differ over a feature a plan names as planned only: the offer alone refuses
        - differ over a feature an add-on names as planned only: the offer alone refuses

<!-- END proof -->

### SC-MKT-016 — An offer cannot be turned into a contract if part of it is no longer on sale

🟢 💰 Every add-on in it has to still be bookable at the moment of purchase.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/checkout-offer-service.test.js`
    - CheckoutOfferService
        - consume blocks a bundle version that went off sale after the offer was made

<!-- END proof -->

### SC-MKT-017 — One offer yields at most one contract, and only once its prices are frozen

🟢 💰 Every selected item carries its own frozen line, so what was agreed is legible item by item.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/checkout-offer-service.test.js`
    - CheckoutOfferService
        - create creates an open offer with a frozen plan line
        - update adds an add-on and prices the offer again
        - every selected bundle version carries its own frozen line
        - a promo code becomes a negative discount line, and removing it removes the line
        - consume freezes the offer
        - consume blocks a bundle version that went off sale after the offer was made
        - consume blocks an add-on deleted after the offer was made
        - consume refuses an offer naming two versions of one add-on, for that reason
        - an offer ${state} is refused, asked to be ${action}
        - getById throws for an unknown offer
- `packages/nest/tests/entitlement-service.test.js`
    - EntitlementService — V3 ContractLineItems
        - reads entitlements from active contract snapshot without catalog join
        - Contract entitlementSnapshot wins over line-item aggregation
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a yearly contract holding a monthly add-on
        - counts the add-on as often as it falls due
        - a yearly add-on beside a yearly plan is counted once
        - each rhythm pays its tax on its own net, so the gross is what the charges come to
        - a monthly contract adds a monthly add-on as it stands
- `packages/nest/tests/subscription-contract-service.test.js`
    - SubscriptionContractService
        - terminate › ends a contract of the tenant it acts for
        - terminate › answers a contract closed when it is read as already closed
        - terminate › answers a contract replaced since it was read as changed, for the caller to
          read again, and leaves its end
        - terminate › answers a contract another end closed since it was read as already closed,
          that end standing
        - terminate › answers another tenant's contract as one that does not exist, and leaves it
        - terminate › does not tell another tenant that a contract of the first one is closed
        - terminate › refuses a caller an end at the start, which names no moment the contract ran
          to
        - terminate › as it begins, for a successor its subscription ended before › ends it at its
          start, terminated: in force on no day
        - terminate › as it begins, for a successor its subscription ended before › answers another
          tenant's contract as one that does not exist, and asks the store nothing
        - terminate › as it begins, for a successor its subscription ended before › refuses one
          already read as closed, as an end of it is
        - terminate › as it begins, for a successor its subscription ended before › answers one
          replaced since it was read with null, and leaves its end
        - createFromOffer creates immutable contract line items from a consumed offer
        - a discount an offer carries without saying what it is for is one in both languages
        - createFromOffer blocks open offers
        - replaceActiveContract closes the old contract and creates a new one
        - a replacement whose rate is refused leaves the previous contract active
        - create requires a plan line item
        - a line whose tax does not close its own gap is refused
        - ${what} is refused when a contract is created directly
        - a line booked in another currency than its contract is refused
        - and a line whose tax does close it goes through
        - contractLineItemToInvoiceLineItem maps the contract snapshot losslessly to an invoice
        - subscriptionContractToInvoiceSnapshot builds a complete invoice projection from the
          contract
        - getActiveInvoiceSnapshotForTenant returns the invoice projection of the active contract
        - getActiveInvoiceSnapshotForTenant throws without an active contract
- `packages/nest/tests/tenant-subscription-bundles-refreeze.test.js`
    - add re-freezes the contract with an unchanged plan
    - ${route} asks the party about the contract it re-freezes
    - cancel re-freezes the contract
    - without a ContractFreezePort, add works unchanged
    - freeze error is non-fatal — the mutation result still comes back
    - a failed mutation triggers no freeze
    - an add-on booking brings the account up to date
        - after the contract takes the booking in
        - a journal that fails does not undo the booking
        - a cancellation charges nothing new

<!-- END proof -->

### SC-MKT-023 — An offer's amounts are computed from the catalogue, never taken from the request

🔵 _(Superseded on 2026-10-04 by `SC-MKT-027`.)_
💰 A caller chooses a plan, a rhythm, add-ons and perhaps a promo code; the plan price comes from
the plan version on sale, an add-on's from its bundle version with the price it carries for that
plan, the promotion from the same choice the public catalogue makes, a promo code's discount from
what the promo module accepts, and the currency and VAT rate from the installation. A plan without a
price for the rhythm, an add-on that is not on sale, not marketed, not compatible or not priced for
the plan, and a code the promo module refuses or cannot check are refused rather than priced at
nothing. When the offer is consumed its stored amounts are computed again from the versions it froze
and the promotions as they stood when it was priced, and its promo code with the promo module as it
stands then, since a code is redeemed when the contract is concluded; an offer whose amounts differ,
or whose code has since expired or run out of redemptions, is refused, so no amount written by
anything else becomes a contract.

_Source:_ release 1.0.0-rc.13

### SC-MKT-024 — An offer is concluded into its contract in one step, or not at all

🟢 💰 Consuming the offer, writing the contract it becomes and the application's own writes for it,
such as starting the subscription, commit together or not at all (`CheckoutOfferService.conclude`).
Everything that can refuse is asked first: the offer is open, its add-ons bookable, its amounts the
catalogue's (`SC-MKT-027`), and the contract passes the checks every contract is held to. A failure
after that undoes the consume and the contract, and the offer can be concluded again. The contract
is built from the offer as the transaction consumes it, and an offer changed after its checks is
refused with `CHECKOUT_OFFER_CHANGED` rather than concluded into a contract it no longer describes.
An offer already concluded for the same tenant answers with its contract, so a caller retrying after
a lost answer, or losing to another call for that tenant, gets the conclusion that stands, and the
application's writes do not run a second time; for any other tenant it is refused as consumed, since
an offer carries no tenant and its link can reach anyone. A failure of the application's own writes
stays that caller's error, whatever another call does meanwhile. A promo code on the offer is
redeemed among those writes, on the same transaction: before it the code is checked only as pricing
checks it, and nothing checks it again afterwards, so a redemption that takes the code's last slot
does not refuse the offer it was redeemed for. Where the persistence bundle has no contract
repository or no transaction runner, concluding refuses to run rather than writing the two apart;
consuming an offer alone (`SC-MKT-017`) stays available and leaves the contract to the caller.

_Source:_ autohauspro#352

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-conclusion-reads-on-its-own-transaction.test.js`
    - an offer concluded where a query beside its transaction is refused
        - on ${where}, for a tenant without add-ons, reads nothing beside it
        - on ${where}, concludes a sign-up whose subscription begins in \
        - on ${where}, concludes over stores whose reads take no transaction
        - concluded ${when} on the caller’s transaction, answers the conclusion that stands
    - an offer with a promo code
        - on ${where}, with ${what}, is ${refusal ?
- `packages/nest/tests/an-offer-is-concluded-with-its-contract.test.js`
    - concluding an offer
        - consumes it, writes its contract and runs the application on one transaction
        - on a transaction the caller holds, opens none of its own and writes everything on that one
        - undoes all of it when the application’s own write fails, and can be concluded again
        - refuses a contract the offer cannot become before anything is written
        - refuses an offer whose amounts no longer match before anything is written
        - refuses an offer whose gross was rounded a cent short, rather than conclude another total
        - answers an offer concluded already with its contract, without running the application
          again
        - gives a caller that loses the race the conclusion that stands
        - refuses the offer to another tenant once it is concluded, rather than handing over the
          contract
        - refuses a caller that loses the race to another tenant
        - refuses an offer changed between its checks and the transaction, writing nothing
        - keeps its own failure when another call concludes the offer during the rollback
        - keeps its own failure under a runner that retries after a refused consume
        - refuses an offer consumed without a contract, rather than concluding it twice over
    - the party an offer is concluded with
        - a subscriber passed in is created on the transaction, before the contract that names it
        - a failure after it undoes the subscriber with the contract, and the next attempt creates
          one
        - a tenant with no subscriber and none passed in is refused before anything is written
        - a subscriber passed in for a tenant that has one is refused before anything is written
        - a subscriber without a legal name is refused before anything is written
        - a retry after the conclusion answers with it and creates no second subscriber
    - a promo code on the offer
        - is not checked again after the redemption took its last slot
        - whose redemption is refused inside the transaction undoes the conclusion
    - without what concluding writes through
        - the service refuses to conclude rather than writing the two apart
        - the module does not start with half of it
        - the module does not start without the parties a contract names
    - an offer for a tenant with a contract
        - in force when the offer’s would take effect is refused, and nothing is written
        - beginning after the offer’s would take effect is refused as well
        - that ended by the moment the offer’s takes effect is concluded beside
        - ending a moment after it is refused
        - that was superseded, or of another tenant, is no hindrance
        - written between the checks and the transaction is refused there, and nothing is consumed
    - an offer naming an add-on the tenant has booked
        - in another version is refused, naming the booking and both versions
        - in the version booked is concluded
        - of another add-on is concluded
        - whose booking has ended is concluded
- `packages/nest/tests/platform-composition.test.js`
    - the checkout offer composer
        - wires concluding from a bundle that has contracts and a transaction runner
        - leaves it unwired where the bundle has contracts but no subscribers
        - leaves it unwired where the bundle has no contract repository
        - refuses to start when the application names half of it and nothing supplies the rest
        - leaves it unwired without a transaction runner

<!-- END proof -->

### SC-MKT-018 — A contract has exactly one plan line and at least one line in total

🟢 💰 And it cannot end before it starts.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/subscription-contract-service.test.js`
    - SubscriptionContractService
        - terminate › ends a contract of the tenant it acts for
        - terminate › answers a contract closed when it is read as already closed
        - terminate › answers a contract replaced since it was read as changed, for the caller to
          read again, and leaves its end
        - terminate › answers a contract another end closed since it was read as already closed,
          that end standing
        - terminate › answers another tenant's contract as one that does not exist, and leaves it
        - terminate › does not tell another tenant that a contract of the first one is closed
        - terminate › refuses a caller an end at the start, which names no moment the contract ran
          to
        - terminate › as it begins, for a successor its subscription ended before › ends it at its
          start, terminated: in force on no day
        - terminate › as it begins, for a successor its subscription ended before › answers another
          tenant's contract as one that does not exist, and asks the store nothing
        - terminate › as it begins, for a successor its subscription ended before › refuses one
          already read as closed, as an end of it is
        - terminate › as it begins, for a successor its subscription ended before › answers one
          replaced since it was read with null, and leaves its end
        - createFromOffer creates immutable contract line items from a consumed offer
        - a discount an offer carries without saying what it is for is one in both languages
        - createFromOffer blocks open offers
        - replaceActiveContract closes the old contract and creates a new one
        - a replacement whose rate is refused leaves the previous contract active
        - create requires a plan line item
        - a line whose tax does not close its own gap is refused
        - ${what} is refused when a contract is created directly
        - a line booked in another currency than its contract is refused
        - and a line whose tax does close it goes through
        - contractLineItemToInvoiceLineItem maps the contract snapshot losslessly to an invoice
        - subscriptionContractToInvoiceSnapshot builds a complete invoice projection from the
          contract
        - getActiveInvoiceSnapshotForTenant returns the invoice projection of the active contract
        - getActiveInvoiceSnapshotForTenant throws without an active contract

<!-- END proof -->

### SC-MKT-019 — A contract that is already closed is not closed again

🟢

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/subscription-contract-service.test.js`
    - SubscriptionContractService
        - terminate › ends a contract of the tenant it acts for
        - terminate › answers a contract closed when it is read as already closed
        - terminate › answers a contract replaced since it was read as changed, for the caller to
          read again, and leaves its end
        - terminate › answers a contract another end closed since it was read as already closed,
          that end standing
        - terminate › answers another tenant's contract as one that does not exist, and leaves it
        - terminate › does not tell another tenant that a contract of the first one is closed
        - terminate › refuses a caller an end at the start, which names no moment the contract ran
          to
        - terminate › as it begins, for a successor its subscription ended before › ends it at its
          start, terminated: in force on no day
        - terminate › as it begins, for a successor its subscription ended before › answers another
          tenant's contract as one that does not exist, and asks the store nothing
        - terminate › as it begins, for a successor its subscription ended before › refuses one
          already read as closed, as an end of it is
        - terminate › as it begins, for a successor its subscription ended before › answers one
          replaced since it was read with null, and leaves its end
        - createFromOffer creates immutable contract line items from a consumed offer
        - a discount an offer carries without saying what it is for is one in both languages
        - createFromOffer blocks open offers
        - replaceActiveContract closes the old contract and creates a new one
        - a replacement whose rate is refused leaves the previous contract active
        - create requires a plan line item
        - a line whose tax does not close its own gap is refused
        - ${what} is refused when a contract is created directly
        - a line booked in another currency than its contract is refused
        - and a line whose tax does close it goes through
        - contractLineItemToInvoiceLineItem maps the contract snapshot losslessly to an invoice
        - subscriptionContractToInvoiceSnapshot builds a complete invoice projection from the
          contract
        - getActiveInvoiceSnapshotForTenant returns the invoice projection of the active contract
        - getActiveInvoiceSnapshotForTenant throws without an active contract

<!-- END proof -->

### SC-MKT-020 — A contract agreed after a cancellation ends when that cancellation does

🟢 Otherwise the ending would last exactly until the next plan change.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-ends-when-the-subscription-does.test.js`
    - a contract frozen after the cancellation
        - inherits the ending rather than starting open
        - while a subscription with no ending freezes open, as before

<!-- END proof -->

### SC-MKT-021 — A tenant can read back the package they were sold

🟢 The frozen selection is visible to them, unchanged, in their own self-service.

_Source:_ release 1.0.0-rc.6

### SC-MKT-025 — The public catalogue says what a new payment method is taken with

🟢 A page that offers the plans can say what will be asked for before anybody reaches a form: the
public catalogue answers whether this installation takes a new payment method at all, and the
methods that form offers, in the order the installation names them. It is derived from the account
`config/saas.yaml#payments.newPaymentMethods` names and the gateway bound for it, rather than kept a
second time on the website — so a page that says "no payment method is taken" keeps saying it only
while it is true. The catalogue is told where to read that answer when it is wired, and a wiring
that cannot reach it refuses to start rather than publishing that none is taken. Which account it is
and who keeps the payment method stay inside: a prospect is told that a card or a direct debit will
be asked for, not where it is kept.

_Source:_ #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/platform-composition.test.js`
    - the catalogue composer
        - a catalogue beside payments reads them from the gateway registry
        - a catalogue without payments is told that none are taken, not left to guess
- `packages/nest/tests/the-public-catalogue-says-what-a-payment-method-is-taken-with.test.js`
    - what the public catalogue says a payment method is taken with
        - an installation that takes none says so
        - an account that takes new payment methods answers with the methods it offers
        - the methods keep the order the installation names them in
        - a gateway bound for an account that takes no new ones takes none
        - a catalogue with no plan versions to show still answers it
        - neither the account nor its provider is in the answer
        - the registry reaches the catalogue in a wired application
        - a catalogue told there is no source takes none
        - a source out of the catalogue’s scope refuses the boot instead of answering

<!-- END proof -->

### SC-MKT-027 — An offer's amounts are computed from the catalogue, never taken from the request

🟢 💰 A caller chooses a plan, a rhythm, add-ons and perhaps a promo code; the plan price comes from
the plan version on sale, an add-on's from its bundle version with the price it carries for that
plan, the promotion from the same choice the public catalogue makes, a promo code's discount from
what the promo module accepts, the currency from the installation, and the VAT rate from the
installation's one source — the file's rate, or where a tax adapter decides, its rate for a
subscriber in the issuer's country, since the subscriber is not known yet. A plan without a price
for the rhythm, an add-on that is not on sale, not marketed, not compatible or not priced for the
plan, and a code the promo module refuses or cannot check are refused rather than priced at nothing.
When the offer is consumed its stored amounts are computed again from the versions it froze and the
promotions as they stood when it was priced, and its promo code with the promo module as it stands
then, since a code is redeemed when the contract is concluded; an offer whose amounts differ, or
whose code has since expired or run out of redemptions, is refused, so no amount written by anything
else becomes a contract. Where a tax adapter decides, the contract is concluded at the rate decided
for the subscriber who takes the offer, with the net amounts as offered, and a code with a fixed
amount takes that amount off what the subscriber pays.

_Source:_ #331 · `docs/explanation/adr/0013-tax-law-is-an-adapter.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-contract-takes-the-rate-its-tax-adapter-decides.test.js`
    - a contract takes the rate the tax adapter decides for its subscriber
        - a subscriber in Germany: 19 %, the code is 8.40 € net, the treatment recorded
        - a business in Austria with a validated number: reverse charge at 0 %, and the code takes
          10 € off
        - a business in Switzerland: not taxable, at 0 %
        - a consumer in France is refused with the adapter sentence, and nothing is written
        - a business in Austria whose number is not validated is refused
        - a contract handed over at a rate other than the decided one is refused, naming the field
        - a subscriber the adapter cannot treat gets no new contract: refused before a change moves
          anything
        - a change that ends in no contract asks for the party alone
        - the question before a change is asked over the contract it ends in: its start, its rhythm
          and its end
        - a successor is decided before the contract in force ends, so a refusal leaves that one
          running
- `packages/nest/tests/an-offer-is-priced-from-the-catalogue.test.js`
    - what a request says is not an amount
        - the public bodies strip amounts before the service sees them
        - a service called without that pipe still prices from the catalogue
        - an update cannot bring amounts in either
    - where each amount comes from
        - the plan version on sale, in the rhythm chosen, with the installation VAT in per cent
        - two different add-ons, each at its own price
        - an add-on's price for that plan and rhythm, its override included
        - the promotion the public catalogue picks, as a discount with its snapshot
        - a promotion tied to a code, or to another language, is not applied
        - a promo code the promo module accepts, on the plan price after its promotion
    - a code and the promotion on the plan together leave something to pay
        - without an adapter the gross after the promotion is the bar
        - with an adapter the net after the promotion is the bar
        - a promotion that leaves nothing is the operator's own: the code takes nothing, and the
          offer stands
        - the plan alone is the price it is measured against: an add-on beside it does not save the
          code
        - the operator may allow it to leave nothing
        - concluding asks again: an allowance taken back since refuses the offer
    - what cannot be priced is refused, not priced at nothing
        - a plan with no version on sale
        - a plan that is not marketed
        - a plan without a price for the rhythm
        - an add-on that is ${reason}
        - the same add-on twice
        - the same add-on twice, in two of its versions
        - an add-on that has been deleted, though its version is on sale
        - a promo code the promo module refuses
        - a promo code where no promo module is registered to check it
        - the module does not start without a plan repository to price from
    - an offer becomes a contract only with the amounts the catalogue gave it
        - an offer as priced is consumed
        - ${what} written into the stored row is refused
        - a promotion that starts after the offer was priced does not unsettle it
        - a promo code the promo module no longer accepts is refused at consumption
        - an add-on renamed after the offer keeps the offer valid
    - the plan version checkout prices
        - is the one on sale at the moment the offer is priced
        - a repository that cannot say which version is on sale stops the start
- `packages/nest/tests/each-discount-line-names-what-it-is-on.test.js`
    - an offer stored with one line for all of its discounts
        - is concluded, and its contract names each discount
        - is refused with ${what}
        - is refused once the plan it froze costs something else
    - concluded at another rate, a fixed code moves the plan’s line and leaves the add-on’s

<!-- END proof -->

### SC-MKT-028 — A checkout offer concludes a first contract, and is refused beside a running one

🔵 _(Superseded on 2026-12-13 by `SC-MKT-034`.)_ 💰 A checkout offer is concluded only for a tenant
without a contract in force when the offer's would take effect, and without one beginning after
that — a tenant in a trial, or one whose earlier contract has ended. Otherwise it is refused with
`CHECKOUT_OFFER_CONTRACT_IN_FORCE` and nothing is written: an offer ends no contract, so the two
would run side by side and both be billed. A running subscription changes through its plan and its
add-ons. An offer already concluded for the same tenant still answers with its contract
(`SC-MKT-017`). The check is made before the conclusion and again in its transaction, and where it
stops: two different offers concluded for one tenant at the same moment can each pass the second
check before the other's contract is written.

_Source:_ #357

### SC-MKT-034 — A tenant's checkout offers conclude one first contract, never a second beside it

🟢 💰 A checkout offer is concluded only for a tenant without a contract in force when the offer's
would take effect, and without one beginning after that — a tenant in a trial, or one whose earlier
contract has ended. Otherwise it is refused with `CHECKOUT_OFFER_CONTRACT_IN_FORCE` and nothing is
written: an offer ends no contract, so the two would run side by side and both be billed. A running
subscription changes through its plan and its add-ons. An offer already concluded for the same
tenant still answers with its contract (`SC-MKT-017`). The check is made before the conclusion and
again in its transaction, under the lock on the tenant's subscription: of two different offers
concluded for one tenant at the same moment, in two tabs, the second waits for the first and is
refused beside its contract.

Where the absolute stops: a tenant without a subscription yet has no row to lock, and the contract
the platform writes for a change of plan or an activation follows once the lock of that change is
let go. A conclusion at that same moment can pass its check before the other contract is written.

_Source:_ #357, #562

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-offer-is-concluded-with-its-contract.test.js`
    - an offer for a tenant with a contract
        - in force when the offer’s would take effect is refused, and nothing is written
        - beginning after the offer’s would take effect is refused as well
        - that ended by the moment the offer’s takes effect is concluded beside
        - ending a moment after it is refused
        - that was superseded, or of another tenant, is no hindrance
        - written between the checks and the transaction is refused there, and nothing is consumed
- `packages/nest/tests/two-offers-of-one-tenant-are-concluded-into-one-contract.test.js`
    - two offers concluded for one tenant at the same moment
        - become one contract: the second waits for the first, and is refused beside it

<!-- END proof -->

### SC-MKT-032 — A concluded offer's contract names the add-ons beside it; those it includes end

🔵 _(Superseded on 2026-12-11 by `SC-MKT-033`.)_ 💰 A customer who booked an add-on before
concluding a checkout offer keeps it, and pays for it from the contract on: the contract an offer is
concluded into names every add-on running beside the offer that the offer does not name itself, each
as a line priced beside the offer's plan in the booking's own rhythm, and its totals count them. An
add-on the offer's plan and add-ons hold whole, together with the add-ons that stay, gets no line,
so nothing charges it, and it ends once the conclusion is committed — at once, or on the day the
contract takes effect where that is later; one cancelled for later is brought forward where the
booking store can. Nothing is credited, since nothing was charged for it without a contract. Where
it cannot be ended, the conclusion stands and the add-on runs on uncharged; the answer names it. A
conclusion made on the caller's own transaction ends nothing itself: its answer names the add-ons,
and the application ends them once it has committed, which is refused for a conclusion that is not
committed. An add-on that cannot run beside the offer's plan refuses the conclusion before anything
is written. Before concluding, the application can read what the conclusion will end and which
add-ons run on, with their lines; where it passes the add-ons the customer was shown and the
conclusion would end others, it is refused with `CHECKOUT_OFFER_CHANGED`, and nothing is written.

_Source:_ #539

### SC-MKT-033 — An offer's contract names the add-ons beside it; those it includes end as weighed

🔵 _(Superseded on 2026-12-24 by `SC-MKT-036`.)_ 💰 A customer who booked an add-on before concluding
a checkout offer keeps it, and pays for it from the contract on: the contract an offer is concluded
into names every add-on running beside the offer that the offer does not name itself, each as a line
priced beside the offer's plan in the booking's own rhythm, and its totals count them. An add-on the
offer's plan and add-ons hold whole, together with the add-ons that stay, gets no line, so nothing
charges it, and it ends once the conclusion is committed — at once, or on the day the contract takes
effect where that is later; one cancelled for later is brought forward where the booking store can.
It ends only while it still stands on the version and with the switch the conclusion weighed it on,
under the lock on the subscription (`SC-BUN-093`), or as read again by a conclusion that stands
already; one moved since was weighed by nobody against the offer. Nothing is credited, since nothing
was charged for it without a contract. Where it cannot be ended — it moved since, or the store fails
—, the conclusion stands and the add-on runs on uncharged; the answer names it. A conclusion made on
the caller's own transaction ends nothing itself: its answer names the add-ons, each with where it
was weighed, and the application hands that answer back to end them once it has committed, which is
refused for a conclusion that is not committed. An add-on that cannot run beside the offer's plan
refuses the conclusion before anything is written. Before concluding, the application can read what
the conclusion will end and which add-ons run on, with their lines; where it passes the add-ons the
customer was shown and the conclusion would end others, it is refused with `CHECKOUT_OFFER_CHANGED`,
and nothing is written. Where it stops: an answer the application builds itself, without where each
add-on was weighed, ends each wherever it stands.

_Source:_ #339

### SC-MKT-036 — An offer's contract names the add-ons beside it, each on the version it runs on

🟢 💰 A customer who booked an add-on before concluding a checkout offer keeps it, and pays for it
from the contract on: the contract an offer is concluded into names every add-on running beside the
offer that the offer does not name itself, each as a line priced beside the offer's plan in the
booking's own rhythm, and its totals count them. An add-on the offer's plan and add-ons hold whole,
together with the add-ons that stay, gets no line, so nothing charges it, and it ends once the
conclusion is committed — at once, or on the day the contract takes effect where that is later; one
cancelled for later is brought forward where the booking store can. It ends only while it still
stands on the version and with the switch the conclusion weighed it on, under the lock on the
subscription (`SC-BUN-118`), or as read again by a conclusion that stands already; one moved since
was weighed by nobody against the offer. Nothing is credited, since nothing was charged for it
without a contract. Where it cannot be ended — it moved since, or the store fails —, the conclusion
stands and the add-on runs on uncharged; the answer names it. A conclusion made on the caller's own
transaction ends nothing itself: its answer names the add-ons, each with where it was weighed, and
the application hands that answer back to end them once it has committed, which is refused for a
conclusion that is not committed. One set to switch to another version on a day — before the
contract takes effect, on that day or after it — is named on the version it is on now, and the
conclusion stands. The run that makes the switch on its day writes the contract that names the new
version: before the contract takes effect it replaces it from its first day (`SC-BUN-108`), so in a
trial the customer is charged the new version's price from the first day; outside a trial the run
waits until a contract is in force (`SC-BUN-092`). Afterwards it writes a successor. An add-on the
new version holds whole ends neither with the conclusion nor with the switch: it stays in the
contract and is charged beside the new version until it is cancelled. A switch made between the
check and the conclusion refuses it, as a booking made then does. An add-on that cannot run beside
the offer's plan refuses the conclusion before anything is written. Before concluding, the
application can read what the conclusion will end and which add-ons run on, with their lines; where
it passes the add-ons the customer was shown and the conclusion would end others, it is refused with
`CHECKOUT_OFFER_CHANGED`, and nothing is written. Where it stops: an answer the application builds
itself, without where each add-on was weighed, ends each wherever it stands.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-change-ends-the-add-ons-it-includes.test.js`
    - concluding an offer ends the running add-ons its plan and add-ons hold whole
        - one the offer’s plan holds ends, named against the plan
        - one an add-on of the offer holds ends, the offer’s add-on named first
        - one held in part stays, and so does one that adds to a quota
        - one cancelled for later ends where it is held, and holds nothing for another
        - of two that hold each other whole with the offer, the dearer ends and the other stays
- `packages/nest/tests/a-concluded-offer-and-the-add-ons-beside-it.test.js`
    - an add-on running beside an offer that neither names nor holds it
        - is named by the contract the offer concludes
        - is named in the rhythm of its booking, beside an offer billed yearly
        - is charged its first paid month beside the plan
        - and every month after it, from the same contract
        - is counted in the contract’s totals, after the offer’s own lines
        - cancelled for a later day, is named, and runs to that day
        - cancelled for a later day, is taken out of what the application says the contract grants
        - that adds to a quota alone is named, as nothing holds a quota
        - that cannot run beside the offer’s plan refuses the offer, which stays open, and nothing
          is written
    - an add-on running that the offer names
        - is the offer’s own, named once, at the offer’s price
    - an add-on running that the offer holds whole
        - with an add-on of the offer, is not named by its contract, nor charged
    - concluding an offer that includes a running add-on whole
        - ends it at the moment of the conclusion, and names what includes it
        - ends it where the offer names its feature by the key it had before, and names it beside
          the offer where nothing was replaced
        - records no end of it, and neither credits nor charges it, as no contract charged it before
        - ends nothing where the conclusion is not written
        - a store that fails ending it leaves the conclusion standing, and the add-on running
        - one cancelled by another request meanwhile is not ended, and the conclusion stands
        - cancelled for a later day, has that day brought forward to the conclusion
        - cancelled for a later day where the store cannot bring it forward, runs to that day
        - that adds to a quota is never ended
        - one cancelled for later holds nothing for another, so the other is not ended
        - the offer’s own add-on, booked ahead of it, is not one beside it, and is not ended
        - where nothing can end it, it runs on, and the conclusion stands
        - concluded a second time, ends nothing again, and answers the conclusion that stands
    - concluding again, once the conclusion stands
        - ends what a store that failed left running, and names it
        - ends what a conclusion committed and never ended, as one cut off before ending them
        - on the caller’s transaction, names what is still to end, and ends nothing
        - leaves alone an add-on booked after the conclusion, which it never included
        - leaves alone an add-on the contract names and charges, once its feature replaces one of
          the offer’s
        - ends nothing, and names nothing, once its contract no longer stands: ${what}
        - the caller’s own ending, come after a later contract took its place, ends nothing
        - a call that loses the race ends what the winner, on its own transaction, left running
    - concluding on the caller’s transaction
        - ends nothing, and names what to end once it is committed
        - the caller ends them after the commit, once and only once
        - ending them for a conclusion that was never committed is refused, and nothing ends
    - an add-on a conclusion includes, moved since the conclusion weighed it
        - names where it was weighed: the version it is on, and no switch
        - ${what} before it is ended: runs on, and the conclusion stands
        - a switch scheduled while the conclusion is checked is weighed under the lock, and the
          add-on ends
        - it ends nothing, and so credits nothing: the plan alone is charged
        - cancelled for a later day and moved before that day is brought forward: runs to its day
        - on the caller’s transaction, moved before the caller ends them: runs on
        - concluded again once a store failed, moved before it is ended again: runs on
    - concluding an offer whose contract takes effect later
        - ${verb} a cancelled add-on that ends ${what}, and says so before
        - cancels a running add-on it includes for that day, so nothing is lost until then
        - brings one cancelled for a later day forward to that day
        - leaves one cancelled for an earlier day as it is
    - what the customer reads before concluding
        - names the add-ons that end and those that run on, with what is due
        - reads only the add-ons of the tenant that asks
        - of an offer concluded for another tenant, is refused before anything is weighed
        - the conclusion ends the add-ons shown
        - a conclusion that would end others than shown is refused, and nothing is written
    - a switch to another version, scheduled while an offer is concluded
        - ${when}, on ${on}: the conclusion stands, and its contract names the version the booking
          is on
        - onto a version that holds another running add-on whole: nothing ends with the conclusion,
          and the contract names both
        - made already, refuses the conclusion, which stays open, and nothing is written
    - the add-ons running, changed while an offer is concluded
        - an add-on booked in another tab refuses the conclusion, which stays open, and nothing is
          written
        - concluded again, its contract names the add-on booked meanwhile
        - on the caller’s transaction, an add-on booked meanwhile refuses it before its contract is
          written
        - an add-on that ended meanwhile refuses the conclusion
        - one it ends, cancelled meanwhile for a later day it cannot be brought forward from,
          refuses the conclusion
        - one that runs to its own day, moved meanwhile to another day, refuses the conclusion
        - one it ends with a contract that takes effect later, cancelled meanwhile for a day before
          then, refuses the conclusion
        - the offer’s own add-on, booked meanwhile in another version, refuses the conclusion
        - one cancelled for a later day meanwhile leaves the conclusion standing, and its contract
          names it
        - one cancelled meanwhile for the day the contract takes effect refuses the conclusion,
          whose price counted it
    - an application that composes the platform
        - concludes through it an offer that ends the running add-on it includes
- `packages/nest/tests/a-conclusion-reads-on-its-own-transaction.test.js`
    - an offer concluded where a query beside its transaction is refused
        - on ${where}, names an add-on running that the offer does not
        - ends the add-on running that the offer includes, once it has committed
        - names the add-on of a subscription begun on the caller’s transaction just before it
- `packages/nest/tests/a-contract-catches-up-with-its-add-ons.test.js`
    - a run moves the add-on to another version in the trial
        - a switch scheduled before the offer was concluded, onto a version that holds another
          running add-on whole: that one ends neither with the conclusion nor with the switch, stays
          in the contract and is charged on

<!-- END proof -->

### SC-MKT-029 — A checkout offer may not name another version of an add-on the tenant has booked

🟢 💰 Where the tenant has a running booking of an add-on, a checkout offer naming another version of
that add-on is refused with `CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION`, which names the
booking and both versions, and nothing is written: the contract would name a version the booking is
not on. The version is changed through the offer beside the add-on (`SC-BUN-107`).

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-offer-is-concluded-with-its-contract.test.js`
    - an offer naming an add-on the tenant has booked
        - in another version is refused, naming the booking and both versions
        - in the version booked is concluded
        - of another add-on is concluded
        - whose booking has ended is concluded

<!-- END proof -->

### SC-MKT-031 — An application previews what a checkout offer costs, and the preview stores nothing

🟢 💰 `CheckoutOfferPricing.price` is what an application shows before an offer is created: injected
from the checkout offer module like any other service, it gives the amounts an offer created from
the same selection at the same moment carries (`SC-MKT-027`), and refuses what creating that offer
would refuse, its feature dependencies included (`SC-MKT-039`). It stores no offer, holds no slot of
a promo code and redeems nothing; a promo code it checks is recorded as an attempt, as every check of
a code is (`SC-PROMO-017`). Where a tax adapter decides, the preview shows the rate for a subscriber
in the issuer's country, as the offer does, and the contract takes the rate decided for the
subscriber who takes it.

_Source:_ #527

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-application-previews-an-offer.test.js`
    - an application injects the preview of an offer
        - ${where}, and it prices what the offer carries
    - the preview is what an offer created from the same selection carries
        - ${what}: the preview equals the offer
        - the combined case carries each part it names
    - what the preview writes
        - with a promo code, the check of the code and nothing else
        - a refused promo code is recorded as an attempt, and the preview refuses
        - without a promo code, nothing at all
    - the preview refuses what creating the offer refuses
        - ${what}: both refuse alike
        - the unmet dependency is named
        - a selection that brings ${what} is priced

<!-- END proof -->

### SC-MKT-035 — A promotion's internal label is the operator's alone

🟢 A customer's offer, the contract and its documents call a promotion by the badge the public
catalogue shows. One without a badge is called a promotional discount there; the label the operator
gave it for their own overview, which may say why or for whom it runs, is in none of them.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-generated-line-reads-in-german-and-english.test.js`
    - a promotion without a badge keeps its internal label from the customer
        - its line is a promotional discount, in both languages
        - beside a code the line names both, so neither stands for what the two take off
        - a badge that was cleared is none
        - the offer the customer is handed carries the internal label nowhere

<!-- END proof -->
