---
title: Language and wording
---

Two audiences read SaaSiCat's text, and they are owed different things. A tenant reads it in the
language they chose. An integrating developer reads diagnostics, and those stay in one language on
purpose. This chapter also fixes what a refusal is: a code that does not change, and a wording
that may.

### SC-LANG-001 — A person reads the interface in the language they chose

🟢 They can change it from the shell, on the sign-in card and during first-run set-up, and the choice
is remembered and outranks whatever the installation configured.

_Source:_ #45 · #47 · release 0.16.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/locale-switcher.test.ts`
    - LocaleSwitcher visibility
        - renders when the app offers several languages
        - renders nothing when the app opted out
        - a context from an older package version still shows it
    - LocaleSwitcher contents
        - the button shows the active language by its own name
        - an app-supplied language is labelled from availableLocales
        - an unknown active locale falls back to its code instead of blanking
        - the accessible label comes from the catalog
        - every offered language becomes a menu entry
    - LocaleSwitcher selection
        - picking an entry writes the shared locale
        - only the active entry carries the check mark
- `packages/ui-vue/tests/i18n.test.js`
    - i18n locales
        - German is the default locale
        - every locale has a catalog, an Intl tag and a switcher label
        - isSaBuiltinLocale accepts shipped locales and rejects anything else
    - createSuperAdminI18n
        - hands over the words of another language than the active one
        - hands over the words of the language where a region has none of its own
        - defaults to the platform locale
        - switching the locale swaps the catalog and the Intl tag
        - the picked locale is written to storage
        - a stored pick outranks the app default
        - a corrupt stored value falls back to the app default
        - persist: false does not read the stored pick
        - persist: false does not write the picked locale
        - an app-supplied Ref is used as-is and outranks the stored pick
        - an app-supplied Ref is not persisted by the platform
    - switcher availability
        - enabled by default
        - switcher: false turns it off
        - a writable Ref keeps it on
        - a writable computed keeps it on
        - a readonly computed turns it off — writes would be swallowed
    - catalog completeness
        - English mirrors the German key structure exactly
        - no message is left empty in either locale
        - no text names a currency of its own: an installation sells in the one of its settings
        - placeholders match between German and English
    - formatMessage
        - replaces named placeholders
        - leaves unknown placeholders verbatim
        - replaces every occurrence of the same placeholder
    - a currency beside a field is written as its sign, or as its code where it has none
    - formatCurrency
        - German uses a decimal comma and dot grouping
        - English uses a decimal point and comma grouping
        - writes the currency it is given, in the language it is given
        - numeric strings are accepted
        - null, undefined and non-numeric input render as an em dash
        - zero is a real amount, not an empty value
    - mergeMessages / resolveMessages
        - overrides replace only the given leaves
        - keys absent from the base catalog are ignored
        - the application’s own page and section names are taken, whatever their keys
        - merging does not mutate the shared catalog
        - without overrides the shared catalog instance is returned
    - locale-aware navigation defaults
        - English labels and sections are the default
        - German locale switches labels and sections
        - explicit label overrides still win over the locale defaults
        - defaultSectionOrder matches the drawer order per locale
        - English sidebar groups under the English section order
    - createSaCatalog — the app owns the language set
        - ships German and English by default
        - an app can offer a single language
        - the offered order is the order given
        - a locale without a catalog is dropped instead of rendering blank
        - an empty selection falls back to everything available
        - an app-supplied language joins the switcher with its own name
        - a partial translation renders, filling gaps from basedOn
        - basedOn defaults to English rather than the reference locale
        - overrides apply to app-supplied languages too
        - has() answers for built-ins and app languages alike
        - resolution is cached — the same object comes back
    - createSuperAdminI18n — app-owned languages end to end
        - a single offered language hides the switcher
        - an app language can be selected and formats with its own tag
        - a stored pick the app no longer offers is ignored
        - an unknown active locale renders the default instead of blanking
        - storageKeyPrefix separates apps sharing one origin
    - helper modules reach app-supplied languages
        - discovery status labels follow an app language
        - the words of a version comparison follow an app language
        - version sale labels follow an app language
        - untranslated keys in those namespaces fall back, not blank
        - overrides reach the same namespaces
    - a page that words a refusal itself
        - says of a wrong code and a wrong token what the refusal says
- `packages/ui-vue-tenant/tests/component/tenant-i18n-provider.test.ts`
    - the tenant catalog reaches a child without a prop
        - an ancestor that provides is read by a grandchild
        - without a provider the shipped catalog fills in, so nothing renders blank
        - the provided catalog wins over the shipped one

<!-- END proof -->

### SC-LANG-002 — The admin interface falls back to English, the backend to German

🟢 Two answers to one question, and knowing which applies where matters: the shipped interface uses
English when nothing else is named, while several backend routes — registration and the public
price list among them — default to German. An installation that names its language everywhere
never meets the difference; one that relies on the default meets it as a screen in two languages.

_(Documented as it stands. One default for both belongs in a breaking change, because moving
either of them changes what an existing installation renders.)_

_Source:_ `docs/guides/upgrade-to-1.0.md` · current practice

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue-tenant/tests/component/tenant-i18n-provider.test.ts`
    - the tenant catalog reaches a child without a prop
        - an ancestor that provides is read by a grandchild
        - without a provider the shipped catalog fills in, so nothing renders blank
        - the provided catalog wins over the shipped one

<!-- END proof -->

### SC-LANG-003 — Which languages an application offers is the application's decision

🟢 SaaSiCat ships two complete ones and lets an installation narrow that set or add its own. A
language added by an installation is usable from its first translated key onwards, falling back
for the rest.

_Source:_ release 0.17.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/locale-switcher.test.ts`
    - LocaleSwitcher visibility
        - renders when the app offers several languages
        - renders nothing when the app opted out
        - a context from an older package version still shows it
    - LocaleSwitcher contents
        - the button shows the active language by its own name
        - an app-supplied language is labelled from availableLocales
        - an unknown active locale falls back to its code instead of blanking
        - the accessible label comes from the catalog
        - every offered language becomes a menu entry
    - LocaleSwitcher selection
        - picking an entry writes the shared locale
        - only the active entry carries the check mark

<!-- END proof -->

### SC-LANG-004 — A missing translation is never an empty line

🟢 Text a reader's own catalogue does not know falls back to the shipped English rather than
disappearing, and never to a bare internal code.

_Source:_ #243 · release 0.19.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/admin-error.test.js`
    - a refusal the platform knows by its code
        - missing a value its sentence names, reads as the failing side said it, never with a hole
- `packages/ui-vue/tests/i18n.test.js`
    - i18n locales
        - German is the default locale
        - every locale has a catalog, an Intl tag and a switcher label
        - isSaBuiltinLocale accepts shipped locales and rejects anything else
    - createSuperAdminI18n
        - hands over the words of another language than the active one
        - hands over the words of the language where a region has none of its own
        - defaults to the platform locale
        - switching the locale swaps the catalog and the Intl tag
        - the picked locale is written to storage
        - a stored pick outranks the app default
        - a corrupt stored value falls back to the app default
        - persist: false does not read the stored pick
        - persist: false does not write the picked locale
        - an app-supplied Ref is used as-is and outranks the stored pick
        - an app-supplied Ref is not persisted by the platform
    - switcher availability
        - enabled by default
        - switcher: false turns it off
        - a writable Ref keeps it on
        - a writable computed keeps it on
        - a readonly computed turns it off — writes would be swallowed
    - catalog completeness
        - English mirrors the German key structure exactly
        - no message is left empty in either locale
        - no text names a currency of its own: an installation sells in the one of its settings
        - placeholders match between German and English
    - formatMessage
        - replaces named placeholders
        - leaves unknown placeholders verbatim
        - replaces every occurrence of the same placeholder
    - a currency beside a field is written as its sign, or as its code where it has none
    - formatCurrency
        - German uses a decimal comma and dot grouping
        - English uses a decimal point and comma grouping
        - writes the currency it is given, in the language it is given
        - numeric strings are accepted
        - null, undefined and non-numeric input render as an em dash
        - zero is a real amount, not an empty value
    - mergeMessages / resolveMessages
        - overrides replace only the given leaves
        - keys absent from the base catalog are ignored
        - the application’s own page and section names are taken, whatever their keys
        - merging does not mutate the shared catalog
        - without overrides the shared catalog instance is returned
    - locale-aware navigation defaults
        - English labels and sections are the default
        - German locale switches labels and sections
        - explicit label overrides still win over the locale defaults
        - defaultSectionOrder matches the drawer order per locale
        - English sidebar groups under the English section order
    - createSaCatalog — the app owns the language set
        - ships German and English by default
        - an app can offer a single language
        - the offered order is the order given
        - a locale without a catalog is dropped instead of rendering blank
        - an empty selection falls back to everything available
        - an app-supplied language joins the switcher with its own name
        - a partial translation renders, filling gaps from basedOn
        - basedOn defaults to English rather than the reference locale
        - overrides apply to app-supplied languages too
        - has() answers for built-ins and app languages alike
        - resolution is cached — the same object comes back
    - createSuperAdminI18n — app-owned languages end to end
        - a single offered language hides the switcher
        - an app language can be selected and formats with its own tag
        - a stored pick the app no longer offers is ignored
        - an unknown active locale renders the default instead of blanking
        - storageKeyPrefix separates apps sharing one origin
    - helper modules reach app-supplied languages
        - discovery status labels follow an app language
        - the words of a version comparison follow an app language
        - version sale labels follow an app language
        - untranslated keys in those namespaces fall back, not blank
        - overrides reach the same namespaces
    - a page that words a refusal itself
        - says of a wrong code and a wrong token what the refusal says

<!-- END proof -->

### SC-LANG-005 — Every string on a screen follows the language that was chosen

🟢 Including the ones assembled from parts. An installation that added a third language got a shell
in that language with thirty-four sentences stranded in another.

_Source:_ release 0.18.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-refusal-reads-as-a-sentence.test.js`
    - a month a refusal names
        - ${code}: is handed to the page to write
        - is one only where the refusal is about months
- `packages/nest/tests/bundles-service.test.js`
    - BundlesService — Editability annotation (Pack 2c)
        - what updateBundleDraft refuses names its days as days
- `packages/nest/tests/validity-window.test.js`
    - the days a refusal names are days, as the stored versions give them back
        - a gap after the predecessor
        - a start before the predecessor’s
        - an end that is not after the start
        - a plan’s version too, over the same rule
        - what is no day at all is quoted as it was given
- `packages/ui-vue/tests/admin-error.test.js`
    - a refusal the platform knows by its code
        - reads in the interface’s language with its values, not in the server’s
        - reads in English where the interface is English
        - is worded by the code the error carries where its body names none
        - missing a value its sentence names, reads as the failing side said it, never with a hole
        - of a code named like an inherited property reads as the failing side said it
        - of a code the platform does not know reads as the failing side said it
    - a refusal that names a word of the platform
        - says a billing cycle in words (${locale})
        - says a state as the page of the features says it (${locale})
        - says the promotion type ${type} as the choice of it says it (${locale})
        - says a month in words (${locale})
        - and leaves what is no month as it came (${locale})
        - says a state and a type in the words an application chose for the pages that show them
        - says it in the words an application chose for itself
        - repeats a word nobody named, and a key the administration knows by its key
        - reads as the failing side said it where ${what}
- `packages/ui-vue/tests/component/a-code-flag-follows-the-language.test.ts`
    - a code flag follows the language that was chosen
        - English reads English
        - German reads German
        - the kind of a capability follows it too, and an unknown one reads as it was sent
        - the flag a status raises follows it too
        - and so does the sentence for a feature with nothing behind it
- `packages/ui-vue/tests/component/a-mail-that-was-not-sent-says-so.test.ts`
    - names the failure, and the mail server’s answer below it
    - names the failure alone where the mail server said nothing
    - says that it was sent where it was
    - that was sent says so, and nothing the server wrote
    - that was not says so, with the mail server’s answer below
    - that was refused before it was tried says why, in the page’s language
- `packages/ui-vue/tests/component/a-page-nobody-set-up-says-so.test.ts`
    - says so to the operator where %s
- `packages/ui-vue/tests/component/a-promo-code-reads-in-words.test.ts`
    - the list of promo codes
        - %s: a code that is %s reads "%s" (%s)
        - writes the discount in its unit and the kind beside it
        - %s: counts the redemptions of %j as "%s"
        - offers its filter by name, an application’s own status included
        - says by name what a code became
    - the page of one promo code
        - says under its name what it takes off and where it stands
        - leaves out of that line what the application does not send
        - lists every setting under the label the dialog gives it
        - reads a code without campaign, note, days or limits as one that has none
        - claims nothing about a setting the application does not send
        - reads %j under "%s" as "%s"
        - hands the dialog a limit sent as text, so saving does not lift it
        - says in the dialog how often it was redeemed, as the list writes it
        - names each figure of its use
        - says that there are no figures where the application sends %s
        - says by name how each redemption stands
    - a discount as text
        - %s of %s reads %s
        - follows the language
- `packages/ui-vue/tests/component/a-promotion-is-created-and-deleted-on-the-price-page.test.ts`
    - the badge a new promotion begins with
        - stands in a language that is switched on later too
        - says why where the server refuses the promotion
    - the badge the preview shows
        - is the one of the language shown
- `packages/ui-vue/tests/component/a-promotion-shows-its-days-as-the-reader-writes-them.test.ts`
    - the days of a promotion
        - are written as ${locale} writes them, in its row and on its bar
        - stay the days a date field reads, once the row is open
        - order the list by day, not by how a day is written
    - a promotion whose stored value is damaged
        - says so in ${locale} and offers no field that would save a part of a value
        - gets a value of its type by choosing the type again
        - shows why another change to it was refused
- `packages/ui-vue/tests/component/a-sentence-of-several-texts-reads-as-one.test.ts`
    - the catalogue of features
        - in %s says what it lists
        - in %s says what a part without a feature lacks
        - in %s counts only the parts the code still has
        - says what to do with a feature that is to be reviewed again
        - says what to do with a quota that is to be reviewed again
        - in %s says who counts a quota: %s
    - the initial setup
        - in %s says which token it asks for
    - an action on a tenant
        - in %s says what it does to whom
- `packages/ui-vue/tests/component/a-sign-in-that-fails-says-why.test.ts`
    - refused for %s
    - failing with %s
- `packages/ui-vue/tests/component/a-status-and-a-role-read-in-words.test.ts`
    - the subscriptions list says how each subscription stands
    - a quota
        - in %s that is %s reads "%s"
        - that is %s says when nobody counts its usage
    - what stands under the name on the sign-in page
        - in %s is "%s" where the application names nothing
        - is what the application names
        - is the label of the running installation before either
        - is left open until the installation answered, so no word is replaced
        - is the word of the page where the installation does not answer
- `packages/ui-vue/tests/component/a-tenant-count-is-written-as-the-language-writes-it.test.ts`
    - in %s writes %s
- `packages/ui-vue/tests/component/an-operator-reads-the-contract-register.test.ts`
    - the contract register
        - writes its days in German as German does
- `packages/ui-vue/tests/component/pilot-dialogs.test.ts`
    - a pilot dialog shows what the route answered
        - creating › a refused address reads as the catalogue sentence, and the prompt closes
        - creating › an application's own refusal reads as the route worded it
        - creating › a refused code keeps the prompt open and says so; the next code creates the
          pilot
        - creating › a failure of the route closes the prompt and reads as the status sentence
        - creating › a second factor not set up is said in the banner, not asked for again
        - creating › without a second factor, the refusal reads the same
        - editing › a refused code keeps the prompt open and says so; the next code saves
        - editing › a failure of the route closes the prompt and reads as the status sentence
- `packages/ui-vue/tests/component/subscriber-record-shows-the-contracts.test.ts`
    - the subscriber's record shows its contracts
        - writes the days of contracts and invoices in German as German does
- `packages/ui-vue/tests/component/tenant-detail-shows-why-a-tenant-is-held-back.test.ts`
    - the days on a tenant’s page
        - are written as ${locale} writes them, in ${timeZone}
        - are a dash where there is none
- `packages/ui-vue/tests/component/the-administration-names-itself-in-the-operators-language.test.ts`
    - what stands under the name in the menu
        - in %s is "%s" where the application names nothing
        - changes with the language
        - is the word of the catalogue where the layout stands alone
        - is what the application names, in every language
        - is the layout’s own before the application’s
        - is the word of the catalogue where the application names an empty one, as on the sign-in
          page
    - the title of a page the menu does not name
        - in %s with %o is "%s"
    - the strip over a running installation
        - in %s says its sentence and nothing else
        - is not there elsewhere
- `packages/ui-vue/tests/component/the-price-page-says-how-recent-it-is.test.ts`
    - the day of the latest entry on the price page
        - reads as ${locale} writes it, whichever entry comes first
    - what the price page says it shows
        - is named in words of %s
        - is in the currency the installation names, its prices too
        - is in euros where the page is mounted without a manifest
- `packages/ui-vue/tests/component/the-scan-banner-speaks-the-language-of-the-page.test.ts`
    - the banner of the last scan
        - in %s, says %s
- `packages/ui-vue/tests/i18n.test.js`
    - i18n locales
        - German is the default locale
        - every locale has a catalog, an Intl tag and a switcher label
        - isSaBuiltinLocale accepts shipped locales and rejects anything else
    - createSuperAdminI18n
        - hands over the words of another language than the active one
        - hands over the words of the language where a region has none of its own
        - defaults to the platform locale
        - switching the locale swaps the catalog and the Intl tag
        - the picked locale is written to storage
        - a stored pick outranks the app default
        - a corrupt stored value falls back to the app default
        - persist: false does not read the stored pick
        - persist: false does not write the picked locale
        - an app-supplied Ref is used as-is and outranks the stored pick
        - an app-supplied Ref is not persisted by the platform
    - switcher availability
        - enabled by default
        - switcher: false turns it off
        - a writable Ref keeps it on
        - a writable computed keeps it on
        - a readonly computed turns it off — writes would be swallowed
    - catalog completeness
        - English mirrors the German key structure exactly
        - no message is left empty in either locale
        - no text names a currency of its own: an installation sells in the one of its settings
        - placeholders match between German and English
    - formatMessage
        - replaces named placeholders
        - leaves unknown placeholders verbatim
        - replaces every occurrence of the same placeholder
    - a currency beside a field is written as its sign, or as its code where it has none
    - formatCurrency
        - German uses a decimal comma and dot grouping
        - English uses a decimal point and comma grouping
        - writes the currency it is given, in the language it is given
        - numeric strings are accepted
        - null, undefined and non-numeric input render as an em dash
        - zero is a real amount, not an empty value
    - mergeMessages / resolveMessages
        - overrides replace only the given leaves
        - keys absent from the base catalog are ignored
        - the application’s own page and section names are taken, whatever their keys
        - merging does not mutate the shared catalog
        - without overrides the shared catalog instance is returned
    - locale-aware navigation defaults
        - English labels and sections are the default
        - German locale switches labels and sections
        - explicit label overrides still win over the locale defaults
        - defaultSectionOrder matches the drawer order per locale
        - English sidebar groups under the English section order
    - createSaCatalog — the app owns the language set
        - ships German and English by default
        - an app can offer a single language
        - the offered order is the order given
        - a locale without a catalog is dropped instead of rendering blank
        - an empty selection falls back to everything available
        - an app-supplied language joins the switcher with its own name
        - a partial translation renders, filling gaps from basedOn
        - basedOn defaults to English rather than the reference locale
        - overrides apply to app-supplied languages too
        - has() answers for built-ins and app languages alike
        - resolution is cached — the same object comes back
    - createSuperAdminI18n — app-owned languages end to end
        - a single offered language hides the switcher
        - an app language can be selected and formats with its own tag
        - a stored pick the app no longer offers is ignored
        - an unknown active locale renders the default instead of blanking
        - storageKeyPrefix separates apps sharing one origin
    - helper modules reach app-supplied languages
        - discovery status labels follow an app language
        - the words of a version comparison follow an app language
        - version sale labels follow an app language
        - untranslated keys in those namespaces fall back, not blank
        - overrides reach the same namespaces
    - a page that words a refusal itself
        - says of a wrong code and a wrong token what the refusal says
- `packages/ui-vue/tests/promo-days-are-read-in-a-zone.test.js`
    - a promo code’s moment, read in a zone
        - says the zone it is read in, as the reader’s language writes a moment
- `packages/ui-vue/tests/use-subscription-draft.test.js`
    - useSubscriptionDraft — the line of the plan
        - counts what the plan includes and leaves the words to the page
- `packages/ui-vue/tests/use-tenant-action-flow.test.js`
    - useTenantActionFlow — a handler that failed
        - says ${what}, and hands the error on
        - behind the second factor, says ${what}
        - without a second factor, a 401 that names nothing is the session
- `packages/ui-vue/tests/who-did-something-is-named.test.js`
    - the name of whoever did something
        - "${tag}" is ${name}
    - the same on a page
        - is written in ${locale}, with a dash for nobody
- `packages/ui-vue-tenant/tests/component/a-booking-states-what-it-commits-to.test.ts`
    - a reason the booking cannot be made reads in the chosen language
        - each of two reasons with one code, with its own values
        - and read again in another order, each still keeps its own
    - a reason against the plan of today reads as a sentence, not as data
        - naming the plan rather than the version, and the rhythm in words of its own
    - a feature the tenant has already
        - is said to be in the plan or the add-on, by its name
        - in English with English quotation marks, and by the key without a name
- `packages/ui-vue-tenant/tests/component/a-refusal-names-what-the-page-shows.test.ts`
    - a refusal the tenant reads
        - names the plan, and each plan of a list
        - names the quota
        - names the features of a list, beside the values as well as among them
        - about the change scheduled before says which one, and that nothing was changed
        - names a billing cycle and a reason in the language of the page
        - writes a day as a day beside the plan it names
        - reads the same as a blocker, and where a hook of the application was refused
        - reads the same in the wizard, whose strings are built from the section’s
    - where nobody names a value
        - a key stays the key, and a word of the code the word
        - and a value the sentence needs and the refusal lacks leaves the server’s own
    - the page the tenant is on brings the names it shows
        - “Plan & usage”: the plan from the catalogue, the quota and the feature from the
          application
        - “My add-ons”: the quota and the feature from the application
        - an application that names one of the three itself keeps the page’s other two
        - “My add-ons”: what an application words itself also reads so on the cards of the page
    - the dialog a locked tenant opens from the banner, above every page
        - names the quota the chosen plan is too small for
        - names the plan and the feature a refused preview is about
        - names the quota where the subscription itself is refused, and why
- `packages/ui-vue-tenant/tests/component/a-refused-cancellation-of-an-add-on-says-why.test.ts`
    - an add-on the tenant cancels
        - is said to be refused, with the reason, and is read again as it stands
        - is said to have failed where the server names no reason, and can be tried again
- `packages/ui-vue-tenant/tests/component/a-return-shows-the-feature-that-is-missing.test.ts`
    - in the dialog a locked tenant opens from the banner
        - speaks the language chosen
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - a request that fails without a reason anybody worded
        - ${name}, where the terms would stand: a sentence, and the confirmation locked
        - on confirming: the sentence, and the terms as they stand when asked again
        - the subscription that cannot be read, in the language of the reader
        - the add-ons that cannot be read
- `packages/ui-vue-tenant/tests/component/a-withdrawn-feature-is-told-beside-the-plan.test.ts`
    - ending at once while a feature is withdrawn
        - calls an add-on the withdrawal lists no line for an add-on, never by the number of its
          booking
- `packages/ui-vue-tenant/tests/component/the-add-ons-dialog-names-no-number.test.ts`
    - an add-on that does not fit the plan
        - is counted in a sentence that names the plan
        - is counted beside the empty dialog too
        - is told in English with the plan’s key where the application gives no name
        - is offered where the application does not say which plan the tenant is on
    - an add-on is called by its name
        - and is an add-on where nobody names it, never its key or the number of its version
    - the price in the list to choose from
        - is written as %s writes %d
        - is written with the currency the application writes, and no other
        - is left out where the add-on has none a month
- `packages/ui-vue-tenant/tests/component/the-concluded-package-reads-in-names.test.ts`
    - the plan concluded
        - is not there where the subscription was concluded without an offer
    - the add-ons concluded with it
        - are said to be none where there were none, and not mentioned where the snapshot does not
          say
        - are counted in one line where nobody the page asks knows their names
    - an offer kept as a whole
        - says the rhythm however the snapshot spells it
- `packages/ui-vue-tenant/tests/component/the-configurator-sells-what-is-priced.test.ts`
    - a promo code applied before the plan or rhythm changes
        - a refused code says why: in the page’s text for the reason, or in the catalogue’s
    - how much the plan includes, below it in the summary
        - is a sentence of the page’s language (%s, %j)
        - and nothing where the plan names no features
- `packages/ui-vue-tenant/tests/component/the-plan-section-calls-things-by-their-names.test.ts`
    - a booking neither the server nor the catalogue names
        - is an add-on in the store, not the number of its version
        - is an add-on in the note that its version was switched

<!-- END proof -->

### SC-LANG-006 — Text a customer reads carries its values beside its code, not inside a sentence

🟢 A sentence with the numbers baked into it cannot be rebuilt in another language by anyone
downstream. A tenant read "Current usage 11 exceeds the target limit 5" in English whatever
language they had chosen, and no integrator could reach it.

_Source:_ #243

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-refusal-names-its-values-in-words.test.js`
    - a word of the platform in a refusal
        - the billing cycle ${cycle} reads as a word in both languages
        - a billing cycle is named in every refusal, also of a code of the application
        - every rhythm a plan is billed in has a name
        - ${code} says each ${kind} in ${language[0]} words
        - a promo code reads the same before its first day as after its last
    - what a value means depends on the refusal that names it
        - from and to are states where a review is refused
        - a type is the promotion’s where its value does not fit
        - from stays a day where a change comes on one
        - a reason and a field stay as they are where they are no word of the platform
    - a key of the application
        - is written by its name, one plan and several
        - is written by its name, a quota
        - is written by its name, the quota ${code} calls a dimension
        - is written by its name, a plan two refusals call otherwise
        - stays the id where a refusal names the row of a plan
        - is written by its name in a list, sent as one or joined into a text
        - stays where nobody names it
    - a value without a name
        - stays as it came: ${what}
        - and one the refusal lacks is not invented
        - a refusal whose code is ${String(code)} names only what means one thing everywhere
        - and the refusal it was read from stays as it was
- `packages/core/tests/a-refusal-reads-as-a-sentence.test.js`
    - every shipped sentence
        - is not said with a hole where its values are missing (${language})
        - carries a name as it was given, quotation marks and braces included (${language})
        - sets a value off in German with German quotation marks
        - calls the second factor’s code what the interface calls it
- `packages/nest/tests/error-params-contract.test.js`
    - error params contract
        - the sources contain coded throw sites at all
        - a refusal worded through codedError is read with every value it carries
        - every throw site supplies the placeholders its message template names
        - all throw sites for one code agree on their params key names
- `packages/nest/tests/preview-issues-are-translatable.test.js`
    - a preview issue can be read in the reader’s language
        - the scan finds the codes at all
        - ${locale} has a text for every code the preview emits
        - every template names only values the issue carries
- `packages/ui-vue/tests/error-facts-are-declared.test.js`
    - the platform brand is on every class it decides for
        - there are error classes to look at — otherwise nothing below looks at anything
        - each status-carrying class calls markPlatformError(this)
        - the brands are counted independently, against a floor that moves with the sources
    - the empty-body sentinel is declared at its throw site
        - every status-0 platform error is marked as one
        - nothing else claims to be one
    - a seam whose answer can be "no body" first asks whether one arrived
        - the helpers are discoverable
        - each one calls requireServerAnswer before it reads a body
        - every file that raises the sentinel also runs the guard
- `packages/ui-vue-tenant/tests/component/a-blocker-speaks-the-apps-language.test.ts`
    - the blocker is read in the language the app chose
        - the shipped German catalogue renders the German sentence
        - the shipped English catalogue renders the English sentence
        - an app's own catalogue wins, in a language the platform does not ship
        - a code the app left untranslated still reads, from the shipped text
        - a code nobody has a text for falls back to the message the backend sent
        - an address with gaps names the fields as the app's billing details do
- `packages/ui-vue-tenant/tests/component/a-refusal-names-what-the-page-shows.test.ts`
    - a refusal the tenant reads
        - names the plan, and each plan of a list
        - names the quota
        - names the features of a list, beside the values as well as among them
        - about the change scheduled before says which one, and that nothing was changed
        - names a billing cycle and a reason in the language of the page
        - writes a day as a day beside the plan it names
        - reads the same as a blocker, and where a hook of the application was refused
        - reads the same in the wizard, whose strings are built from the section’s
    - where nobody names a value
        - a key stays the key, and a word of the code the word
        - and a value the sentence needs and the refusal lacks leaves the server’s own
    - the page the tenant is on brings the names it shows
        - “Plan & usage”: the plan from the catalogue, the quota and the feature from the
          application
        - “My add-ons”: the quota and the feature from the application
        - an application that names one of the three itself keeps the page’s other two
        - “My add-ons”: what an application words itself also reads so on the cards of the page
    - the dialog a locked tenant opens from the banner, above every page
        - names the quota the chosen plan is too small for
        - names the plan and the feature a refused preview is about
        - names the quota where the subscription itself is refused, and why
- `packages/ui-vue-tenant/tests/component/message-parts.test.ts`
    - a message becomes parts
        - the substituted date is the emphasised one
        - other values are substituted without emphasis
        - a placeholder nobody supplied stays visible
        - an unclosed brace is left alone rather than eating the rest
        - a message without placeholders is one part
        - two dates are both emphasised
    - a message becomes one string
        - with its values in place, as they were given

<!-- END proof -->

### SC-LANG-007 — A refusal code never encodes its own subject

🟢 The subject travels as a value beside the code. Building a code out of the quota or the plan it is
about made the set of codes grow with every quota an installation defines, so no catalogue of
translations could ever be complete.

_Source:_ #243

<!-- BEGIN proof -->

_Tested by:_

- `tests/a-refusal-code-is-a-constant.test.js`
    - a refusal code is a constant, not something built
        - there are shipped sources to look at
        - no shipped source assembles a code
        - the detector sees the shapes it was written for
        - and leaves alone the shapes that are not it

<!-- END proof -->

### SC-LANG-008 — A refusal is identified by a stable code; only its wording may change

🟢 The code is the contract. Renaming or removing one is a breaking change; rewording its text is
not, and which group a code is listed under is presentation only.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/error-messages.test.js`
    - shipped error messages
        - the code map carries the one code declared in another file
        - ${locale} has a text for every error code
        - ${locale} has no text for an unknown code
        - no text names a currency of its own: an installation sells in the one of its settings
        - every locale interpolates the same placeholders per code
    - formatErrorMessage
        - substitutes named values
        - leaves an unknown placeholder visible rather than dropping it
        - leaves the placeholder for a value without a text of its own
        - reads text, numbers, booleans, dates and lists of them as before
        - treats null like a missing value
    - resolveErrorMessage
        - prefers the consumer override
        - falls back to the shipped default
        - falls back to the message when the code has no text
        - falls back to the code only when there is no message either
        - reads top-level body fields when a placeholder is not in params
        - params win over a top-level field of the same name
        - gives a sentence that names a value the body did not bring way to the message
        - shows the sentence with its hole only where the body brings no message either
        - reads a code named like an inherited property, \
    - catalogueSentenceFor
        - words a known code in the catalogue, its placeholders filled from params
        - reads a top-level field where params name none, and params win over one
        - words a sentence without placeholders as it stands
        - answers nothing for ${why}, so the caller falls back
- `packages/nest/tests/error-params-contract.test.js`
    - error params contract
        - the sources contain coded throw sites at all
        - a refusal worded through codedError is read with every value it carries
        - every throw site supplies the placeholders its message template names
        - all throw sites for one code agree on their params key names
- `packages/nest/tests/feature-guard.test.js`
    - StaticFeatureGuard — FEATURE_NOT_LICENSED body
        - emits the full FeatureNotLicensedBody with empty offers
- `packages/nest/tests/version-publish.test.js`
    - PublishValidationError
        - has name + code
- `packages/ui-vue/tests/component/a-sign-in-that-fails-says-why.test.ts`
    - refused for %s
    - failing with %s
- `packages/ui-vue/tests/use-tenant-action-flow.test.js`
    - useTenantActionFlow — a handler that failed
        - says ${what}, and hands the error on
        - behind the second factor, says ${what}
        - without a second factor, a 401 that names nothing is the session
- `tests/error-identity-across-entries.test.js`
    - AdminError across the CJS entries of @saasicat/ui-vue
        - the two entries really do hand out separate classes
        - instanceof does not survive the split
        - the brand does, and the error keeps everything it carried
        - a foreign error is still wrapped, so the brand is not a blanket pass
    - the declarations about a failure survive the split too
        - a transport failure marked through one entry is read back through the other
        - an empty response marked through one entry is read back through the other
        - an unmarked error is not mistaken for either

<!-- END proof -->

### SC-LANG-009 — An integrator resolves their own refusals and SaaSiCat's through one mechanism

🟢 An integrator's catalogue is mostly their own text, not a re-translation of the platform's, and
resolving both through one path is the reason the mechanism exists.

_Source:_ #244

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/preview-issues-are-translatable.test.js`
    - a preview issue can be read in the reader’s language
        - the scan finds the codes at all
        - ${locale} has a text for every code the preview emits
        - every template names only values the issue carries
- `packages/ui-vue-tenant/tests/component/a-blocker-speaks-the-apps-language.test.ts`
    - the blocker is read in the language the app chose
        - the shipped German catalogue renders the German sentence
        - the shipped English catalogue renders the English sentence
        - an app's own catalogue wins, in a language the platform does not ship
        - a code the app left untranslated still reads, from the shipped text
        - a code nobody has a text for falls back to the message the backend sent
        - an address with gaps names the fields as the app's billing details do

<!-- END proof -->

### SC-LANG-010 — Diagnostics an integrator reads are English and are not translated

🟢 Boot failures, log lines and console messages are read by the person integrating SaaSiCat, and one
language is what makes them searchable. Translating them once put the platform's internal wording
on a tenant's screen instead of the catalogue's.

_Source:_ #150 · release 0.19.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/diagnostics-are-not-translated.test.js`
    - the diagnostics this package brands are not translated
        - the error classes are discoverable — otherwise nothing below looks at anything
        - no construction of one takes its message from the catalog
- `packages/ui-vue/tests/diagnostics-survive-the-locale.test.js`
    - the diagnostic of a failing seam does not depend on the UI language
        - ${name} says the same thing in German and in English
        - ${name} shows the operator the catalog's sentence, in their language

<!-- END proof -->

### SC-LANG-011 — Everything that ships is written in English

🟢 Code, comments, documentation, developer-facing errors, release notes and the command-line tools.

_Source:_ #150 · release 0.22.0

<!-- BEGIN proof -->

_Tested by:_

- `tests/what-ships-is-written-in-english.test.js`
    - what ships is written in English
        - there are shipped files to look at — otherwise nothing below looks at anything
        - none of them carries a German word
        - a catalogue declares itself, and only in its head
        - a catalogue is exempt in its values and read everywhere else
        - only Markdown may declare that it names the German it removes
        - the test tree and the published history are out of scope, the rest is in
        - the reader finds a German word wherever it stands, and only a whole one
        - a word that is also English is not on the list

<!-- END proof -->

### SC-LANG-012 — SaaSiCat carries no vocabulary from anybody's business

🟢 Shipped example text is neutral; an installation supplies its own wording for its own domain.

_Source:_ release 0.17.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/registration-helpers.test.js`
    - slugify: the fallback carries no domain vocabulary
- `packages/ui-vue/tests/no-hardcoded-app-prefix.test.js`
    - Platform package: no hardcoded app URL prefixes
        - No composable/loader has `/api/(v1/)?{admin,billing}/...` as a default
    - Platform package: useTenants explicitly requires an endpoint
        - useTenants() WITHOUT the endpoint option throws with a clear error message

<!-- END proof -->

### SC-LANG-013 — A message says what to do next, not only what went wrong

🟢 A locked verification says to request a new code; a missing setting names the file and the field;
a refused booking names the plan and the rhythm it could not price.

_Source:_ `docs/reference/error-codes.md` · `docs/reference/options.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-refusal-reads-as-a-sentence.test.js`
    - what a sentence promises and what it leaves out
        - a promotion that is gone is named by no id, and the reader told what to do
- `packages/core/tests/error-messages.test.js`
    - shipped error messages
        - the code map carries the one code declared in another file
        - ${locale} has a text for every error code
        - ${locale} has no text for an unknown code
        - no text names a currency of its own: an installation sells in the one of its settings
        - every locale interpolates the same placeholders per code
    - formatErrorMessage
        - substitutes named values
        - leaves an unknown placeholder visible rather than dropping it
        - leaves the placeholder for a value without a text of its own
        - reads text, numbers, booleans, dates and lists of them as before
        - treats null like a missing value
    - resolveErrorMessage
        - prefers the consumer override
        - falls back to the shipped default
        - falls back to the message when the code has no text
        - falls back to the code only when there is no message either
        - reads top-level body fields when a placeholder is not in params
        - params win over a top-level field of the same name
        - gives a sentence that names a value the body did not bring way to the message
        - shows the sentence with its hole only where the body brings no message either
        - reads a code named like an inherited property, \
    - catalogueSentenceFor
        - words a known code in the catalogue, its placeholders filled from params
        - reads a top-level field where params name none, and params win over one
        - words a sentence without placeholders as it stands
        - answers nothing for ${why}, so the caller falls back
- `packages/ui-vue/tests/admin-error.test.js`
    - AdminError
        - defaults to status 0 — a request that never produced one
        - the diagnostic message names the request, the status and the code
        - the diagnostic carries the detail when there is one
        - an explicit message overrides the derived one
        - cause is preserved
    - isAdminError
        - recognises an instance
        - rejects a plain error, a look-alike object, and nothing at all
    - isEmptyResponse
        - recognises what a throw site marked, and nothing else
        - the marker is not enumerable, so it does not leak into a log line
    - isTransportFailure
        - recognises what a client marked, and nothing else
        - marking a non-object is a no-op rather than a second failure
        - the marker is not enumerable, so it does not leak into a log line
    - toAdminError
        - passes an AdminError through untouched
        - reads an axios rejection: status, code, body, url and method
        - a status-bearing error with an unreadable body has no detail at all
        - joins a NestJS ValidationPipe message array instead of stringifying it
        - reads one of the package’s own API errors, which carry status and body
        - an answer that was empty is not a connection problem
        - a consumer client rejecting with status 0 is not an empty response
        - a manifest 304 that survives to be thrown is a diagnostic like any other
        - a real HTTP failure is not an empty response
        - a declared transport failure keeps its diagnostic off detail, so the catalog answers
        - an axios failure with no response is transport too
        - but an interceptor’s own error is not, however much of axios it carries
        - but an error from app code keeps its message — that IS what was said
        - wraps a thrown string
        - survives a thrown nothing
    - a refusal the platform knows by its code
        - reads in the interface’s language with its values, not in the server’s
        - reads in English where the interface is English
        - is worded by the code the error carries where its body names none
        - missing a value its sentence names, reads as the failing side said it, never with a hole
        - of a code named like an inherited property reads as the failing side said it
        - of a code the platform does not know reads as the failing side said it
    - a refusal that names a day
        - writes the day the platform named as the interface writes days
        - and only the values it names as days
        - and leaves a refusal that names none as it came
    - a refusal that names a word of the platform
        - says a billing cycle in words (${locale})
        - says a state as the page of the features says it (${locale})
        - says the promotion type ${type} as the choice of it says it (${locale})
        - says a month in words (${locale})
        - and leaves what is no month as it came (${locale})
        - says a state and a type in the words an application chose for the pages that show them
        - says it in the words an application chose for itself
        - repeats a word nobody named, and a key the administration knows by its key
        - reads as the failing side said it where ${what}
    - a refusal that names an amount
        - writes the amount as the interface writes money, in the currency the refusal names
        - with the days and the name beside it, as either language writes them
        - in the currency the refusal names, not the interface’s
        - and only the values it names as amounts
        - and leaves an amount as it came where the refusal names no currency
    - a transport failure is declared by the client, not read off the class
        - a null dereference is not a connection problem
        - a real fetch failure still says "check your connection"
        - a malformed URL is a transport failure too, not an unknown one
        - the client passes a response through untouched
    - toAdminError and consumer errors
        - a consumer error carrying a status keeps its message
        - a consumer error merely NAMED like ours is still a consumer error
    - emptyResponse is read off the throw site, not off the class
        - a mutation the server answered without a body is an empty response
        - a boot GET a client resolved as status 0 never reached the server
        - a manifest GET a client resolved as status 0 never reached the server
        - nor did a mutation a client resolved as status 0 — on any of the surfaces
        - a discovery load a client resolved as status 0 never reached the server
    - toAdminError and rejections that are not Errors
        - a plain object keeps the message it carries
        - an Error from another realm is such an object
        - an object with nothing readable falls through to the generic wording
        - a non-string message is not a message
    - adminErrorMessage
        - what the failing side said outranks anything the platform could guess
        - maps the statuses that have their own wording
        - any other status falls through to the generic template, with the number in it
        - a failure nothing knows anything about says so, rather than blaming the network
        - a seam that declares the request never went out gets the network wording
        - converts before formatting, so an axios rejection needs no pre-processing
        - German is a complete alternative, not a fallback to English
    - HttpJsonError is AdminError
        - the two names are one class, so an existing instanceof check keeps working
    - getJson / postJson raise AdminError
        - a non-2xx carries status, code, detail, url and method
        - postJson reports its own method
        - an error body that is not JSON does not become a second failure
        - a validation rejection keeps its constraints — the array is joined here too
        - a 2xx still returns the parsed body
    - httpStatusOf reads the status whichever shape carries it
        - an AdminError carries it at `status`
        - an axios rejection carries it at `response.status`
        - anything else has none
- `packages/ui-vue-tenant/tests/component/a-refused-cancellation-of-an-add-on-says-why.test.ts`
    - an add-on the tenant cancels
        - is said to be refused, with the reason, and is read again as it stands
        - is said to have failed where the server names no reason, and can be tried again

<!-- END proof -->

### SC-LANG-014 — A contract line the platform writes itself reads in German and in English

🔵 _(Superseded on 2026-12-24 by `SC-LANG-015`.)_ A discount, a price held until a day, an add-on the
plan now includes, a reduction while a feature is withdrawn: each is called something in German with
English beside it, as the rest of an invoice and a confirmation is. The title is frozen with its
line, and the account and every invoice show it as it stands there, so it cannot be translated
later. A promo code's line says what the code grants — the percentage and for how long — and names a
promotion beside it where both take something off.

Where this stops: a plan, an add-on, a feature and a promotion are called what the catalogue calls
them, in the language the operator wrote it in, and a line written before this keeps its title.

_Source:_ #339

### SC-LANG-015 — A line the platform writes itself reads in German and in English

🟢 A discount, a price held until a day, an add-on the plan now includes, a reduction while a feature
is withdrawn: each is called something in German with English beside it, as the rest of an invoice
and a confirmation is. The title is frozen with its line, so it cannot be translated later, and the
account and the invoices show it in both languages as it stands there. Of a discount of which one
part is over they show the rest, in both languages too (`SC-PRIC-140`). A promo code's line says
what the code grants — the percentage and for how long — and names a promotion beside it where both
take something off.

Where this stops: a plan, an add-on, a feature and a promotion are called what the catalogue calls
them, in the language the operator wrote it in, and a line written before this keeps its title.

_Source:_ #339 (decided 2026-12-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-discount-line-names-what-it-takes-off.test.js`
    - a discount is called what of it still runs, on the contract and in the account
        - what
- `packages/nest/tests/a-generated-line-reads-in-german-and-english.test.js`
    - the discount line of a promo code says what the code grants, in both languages
        - a code for ${what}
    - the discount line of a promotion
        - is called what the operator calls the promotion, and nothing beside it
        - says which add-on it is on, beside the plan’s own under its badge alone
        - tells the two apart where both are called the same
        - names the promotion and the code in each language where both take something off
    - no line is named where it is written
        - the sources write titles, so the next test has something to read
        - each is a name from the catalogue, or one of `generated-line-titles.ts`
- `packages/nest/tests/a-reduction-is-written-into-the-contract.test.js`
    - the reductions of a withdrawal
        - are written into a successor of the contract in force, which keeps everything else
- `packages/nest/tests/each-discount-line-names-what-it-is-on.test.js`
    - the lines on what the customer gets
        - the invoice takes each off under its own title
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a contract a retirement writes
        - holds the price of a switch to a dearer replacement as a discount line until the date
- `packages/nest/tests/subscription-contract-service.test.js`
    - SubscriptionContractService
        - a discount an offer carries without saying what it is for is one in both languages

<!-- END proof -->

### SC-LANG-016 — A page or menu section has one name per language, the application's own too

🟢 The menu, the title of the page and its tile on the dashboard read one name, so an operator told
to look under "Unmatched payments" finds a page that calls itself that, in every language the
interface is offered in. An installation that calls a page something else says so in one place,
language by language, and all three follow. An application names its own pages and sections there
too, and one it leaves unnamed in a language is called what its manifest calls it. A section of the
platform goes by a word that holds in every language, such as `billing`: a page put there by that
word stands there whichever language is read, and one put there by the name a language gives the
section stands there in that language only.

Where it stops: a page or section of the platform that an added language leaves unnamed has the
platform's name in the language it is based on (`SC-LANG-003`), not the one the installation gives
it there. A title an application hands a page, writes in a page of its own or gives a tile of its
own is the application's. A page that shows one record, and the plans page while it shows a
comparison or a single plan, is called what it shows. And a new name for a page does not reword the
sentences elsewhere that mention it.

_Source:_ #339 (decided 2026-12-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/a-page-is-called-what-the-menu-calls-it.test.js`
    - every page the menu can hold
        - ${key} answers where the menu sends, under the menu’s name
- `packages/ui-vue/tests/component/the-menu-opens-one-section-at-a-time.test.ts`
    - entries the application adds beside the manifest
        - join a section of the platform by its word, in every language
    - the menu in another language
        - keeps the section open that the reader opened, a platform one or an own one
        - names the application’s own page alike in the header and on the dashboard
    - the order of the sections
        - is the platform’s in every language
        - is the application’s where it gives one, with the pages it puts elsewhere
    - the title of a page
        - is the menu’s name for it, in every language and where the application renames it
- `packages/ui-vue/tests/i18n.test.js`
    - mergeMessages / resolveMessages
        - the application’s own page and section names are taken, whatever their keys
- `packages/ui-vue/tests/the-menu-orders-its-pages.test.js`
    - the menu of the platform’s own pages
        - in a language translated in part, the rest is English and nothing is blank
    - a section written by its word
        - is that section in every language, for a page of the application
        - is that section for a page of the platform the application moves
        - written by the name one language gives it, is that section in that language only
        - a word that is no section’s stays the name of a section of its own
    - what the application calls its own pages and sections
        - is what the manifest says where no language names them
        - is what the overrides of the language say, entry by entry
        - is what an added language says, and overrides on top of it add to that
        - what an added language leaves out is not taken from the overrides of another
        - an entry left blank, and one an object inherits, name nothing
        - a page or section the platform does not have cannot be added to its own words
- `packages/ui-vue/tests/use-nav.test.js`
    - the menu of a shell of the application’s own
        - says the names the installation gives, in the platform’s order
        - says the names of a language the application adds, and follows the switcher
        - reads the platform’s words where the caller names a language
        - reads the words the caller hands it, before any language
        - is empty until the manifest is there

<!-- END proof -->
