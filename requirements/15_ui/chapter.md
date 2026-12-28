---
title: Working in the interface
---

The administration is an application SaaSiCat hands over; the tenant-facing pieces are guests in
somebody else's. This chapter says what a person can expect from either: that screens behave
alike, that failures appear where they were caused, and that nothing irreversible happens without
saying what it will do.

### SC-UI-001 — Every standard screen is built the same way

🟢 The same blocks in the same order, so a screen an integrator adds stands next to the shipped ones
without looking like a guest, and a person who has learned one screen has learned the rest.

_Source:_ ADR 0008 · `docs/explanation/design-guide.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/admin-page-shell.test.ts`
    - AdminHero
        - renders the title as the page heading
        - omits the subtitle and the actions bar when neither is supplied
        - renders a markup subtitle through the slot
    - AdminSection
        - names the section by pointing aria-labelledby at its own heading
        - gives sibling sections distinct heading ids
        - renders no heading level above h2
    - page shell contract
        - the source sweep actually finds the pages it claims to check
        - AdminPage renders no &lt;main&gt; — the landmark belongs to AdminLayout
        - no content page renders its own &lt;main&gt; or a QPage
        - no content page hand-writes the hero markup instead of using AdminHero
        - AdminHero renders the only &lt;h1&gt; in the package
        - no view renders its hero inside the page body
        - no view hand-writes the reload button instead of using AdminRefreshBtn
        - no view writes its own table instead of using AdminTable
        - a component whose only job is to emit is never used without a listener
        - the actions column is filled through row-actions, not body-cell-actions
        - no page declares its own statistic tile styling
        - an unscoped page style reaches only its own sub-components
        - no page block titles itself with a heading-shaped &lt;div&gt;
        - no view writes its own disclosure instead of using AdminAccordion
    - the boundaries a page keeps
        - the sweep reaches the pages it claims to check
        - no page reaches for Quasar directly
        - no page redeclares the frame the theme draws
        - a page imports only from the layers below it
        - no primitive hard-codes a user-visible string
        - no file grows past the budget for its layer
- `packages/ui-vue/tests/e2e/consumer-dialogs-wear-the-theme.spec.ts`
    - a page, its dialog and the list of a select are set in one font
- `packages/ui-vue/tests/pages-take-no-callbacks.test.js`
    - a page takes no callbacks
        - the guard reads every page in `src/pages/`
        - no prop in `src/pages/` is callable, and none exceeds the cap
        - the one exception says why, in its own source
    - the guard fails on what it forbids
        - an inline callback prop
        - a callback hidden behind a type alias — what a pattern cannot see
        - a sixth prop
        - an exception tag with no real reason
        - a declared exception passes
- `tests/baselines-record-a-page-at-rest.test.js`
    - recorded baselines
        - none of them recorded a node that was leaving

<!-- END proof -->

### SC-UI-002 — Mounting a shipped screen costs no wiring

🟢 An application that needs one operation to behave differently replaces that one operation and
keeps the other nine. Before this, mounting one screen cost between 8 and 145 lines of glue with
no rule saying which.

_Source:_ ADR 0008

<!-- BEGIN proof -->

_Tested by:_

- `packages/create-saasicat-admin/tests/scaffold.test.js`
    - parseArgs
        - positionals + flags + tokens are separated
    - applyTokens
        - replaces only tokens, passes other **X** strings through
    - walkTemplates
        - finds all .tpl files under templates/
    - scaffold
        - writes all templates into target + replaces tokens
        - dryRun writes nothing
    - bin entry point
        - runs through a bin symlink, as npm create / npx invoke it
- `packages/ui-vue/tests/boot-loader.test.js`
    - BootLoader.load
        - returns body on 200
        - sends GET to the configured endpoint
        - configurable endpoint
        - throws BootLoadError on non-200
        - endpoint is required: without an endpoint BootLoader throws
- `packages/ui-vue/tests/component/bootstrap-installs-what-it-provides.test.ts`
    - resolveQuasarOptions
        - with no app options, the platform set is installed
        - an app configuring Quasar still gets every plugin the ports need
        - the app’s own config is kept
        - an app may replace a plugin with its own build
        - an app that passes only a config keeps the whole platform set
    - the pages' own Quasar is configured like the application's
        - with the class the theme reaches a dialog by
        - with the class the application names, beside it
    - the resource registry is installed only with a real client
        - an app that names its client gets a registry
        - an app that does not gets none, rather than one wired to a bare fetch
- `packages/ui-vue/tests/component/promo-code-detail-follows-the-route.test.ts`
    - PromoCodeDetailPage follows the route param
        - navigating from one code to another loads the second
- `packages/ui-vue/tests/component/route-mounted-pages.test.ts`
    - pages mounted by createAdminRoutes()
        - ${name} declares no required props
        - ${name} mounts with no props and without Vue warnings
        - the roster covers every page create-admin-routes mounts directly
    - AdminManifestErrorPage retry
        - boots into a guarded route rather than reloading the public error route
        - discards the cached manifest before booting, not after
    - AdminManifestErrorPage without callbacks
        - its buttons are wired to handlers, never to a possibly-undefined prop
- `packages/ui-vue/tests/component/tenant-detail-follows-the-route.test.ts`
    - TenantDetailPage follows the route param
        - navigating from one slug to another loads the second
- `packages/ui-vue/tests/component/the-plan-page-steps-aside-for-its-steps.test.ts`
    - shows its list where no step is open
    - steps aside for a step, and is back when the step is left
    - leads a step opened without a draft to the list
    - leads through the wizard below its own address, with the draft
    - comes back from the review once the draft is saved, for good
    - the page follows from one of its addresses to another
    - a save that ends after the operator went elsewhere still leads to the plans
    - a step reached by the browser once its plan was left
        - leads to the list, not to a page with nothing on it
        - does not open the draft under the plan opened since
    - a write the server refuses, in the review
        - says why a draft was not saved, and no longer once it is opened again
        - writes a new version once, however often publishing it is refused
    - the standard pages bring the steps of the wizard
        - below the plans page, at its own address and at another
        - below the plans page at the address of another standard page
        - and leave the children an application lists itself
        - and give no other page any
- `packages/ui-vue/tests/integration.test.js`
    - Full bootstrap flow: Boot → Manifest → Routes → Actions
        - Consumer login bootstrap sequence
        - Cache-hit path: second manifest load returns 304
        - Logout path: clearCache clears everything
        - Manifest reload after a `manifest reload` action invalidates the cache
    - Drift detection: manifest vs. consumer shell build
        - Action drift detected: manifest action without a handler
        - UI rejects routes with a missing capability
    - Bulk publish: end-to-end with server path
        - Publish 3 drafts: 2 OK, 1 conflict — atomic progress
- `packages/ui-vue/tests/pages-barrel-is-complete.test.js`
    - the pages barrel and the pages directory agree
        - there are pages to compare
        - every page on disk is in the barrel
        - every entry in the barrel is a page on disk
        - each name matches the file it loads
    - the standard routes point at pages that exist
        - there are routes to check
        - each names a page the barrel maps
        - no two routes answer the same path
        - the error page is not among them
- `packages/ui-vue/tests/pages-read-the-params-their-routes-declare.test.js`
    - a page reads the route parameter its route declares
        - the table was read at all
        - every parameterised route is answered by a page that reads it
    - the reader sees what it has to see
        - a mismatched read is reported
        - a read written across lines counts
        - a bracketed read counts
        - the path parser finds the parameter
- `packages/ui-vue/tests/plan-step-routes-exist.test.js`
    - every step of the plan wizard navigates to a registered route
        - the addresses of the steps are the routes below the plans page
        - the plan pages are found, and an address written in one would be too
        - ${page} writes no address itself
- `packages/ui-vue/tests/platform-loaders.test.js`
    - createPlatformLoaders
        - returns BootLoader + ManifestLoader instances
        - derives default endpoints from apiBase
        - honors explicit endpoint overrides
        - passes storageKeyPrefix and the client through to ManifestLoader
- `packages/ui-vue/tests/the-fixture-installs-what-the-bootstrap-does.test.js`
    - the visual fixture installs what createSuperAdminApp installs
        - both files were actually read
        - no seam the bootstrap installs is missing from the fixture
    - the reader sees what a pattern would miss
        - a provide spread over several lines is found
        - a missing key is reported rather than passed over
- `packages/ui-vue/tests/the-pages-read-the-installed-quasar-config.test.js`
    - the node a page opens a dialog in is configured by the application
        - every built chunk that reads the class of that node reads the shared configuration
        - the class is all the pages' Quasar reads there
    - a part an application mounts by itself
        - opens a dialog without asking for the packages of the whole application
        - and the reading above sees them where they are loaded
    - a build in which Quasar keeps its configuration elsewhere
        - fails, and names the module it looked for
        - passes once the module was replaced
        - is not mistaken for one on Windows, where Node writes the path with backslashes
        - leaves the failure of a build that broke before standing

<!-- END proof -->

### SC-UI-003 — Replacing one operation that does not exist is refused at start-up

🟢 With the list of the ones that do. A typo in an override is otherwise a call that quietly keeps
the old behaviour until somebody notices an approval was never recorded.

_Source:_ release 0.26.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/app-served-resources.test.js`
    - pilotsResource — the paths a consumer already serves
        - ${c.op} calls ${c.method} ${c.url}
        - every operation this descriptor declares has a case above
    - platformEmailResource and emailHistoryResource
        - ${name}.${c.op} calls ${c.method} ${c.url}
        - ${name}: every operation has a case above
    - the second factor travels as a header, and only when there is one
        - ${name} sends the header with a code
        - ${name} sends no header for an empty code
    - the operations the platform ships but does not serve
        - users.resetPassword posts the audit reason
        - users.deactivate posts the audit reason
        - promoCodes.detail reads one code by id
    - dashboardResource — the endpoint comes from the card, not from us
        - reads exactly the endpoint the card declares
        - a reading, not a rendering — the timestamp comes back unformatted
        - a body with no recognised number reads as null, not as a failure
- `packages/ui-vue/tests/catalog-composables.test.js`
    - usePlans
        - the endpoint is required
        - load() filters by project key and sends the auth header
        - load() without a token sends none rather than an empty one
        - a failed load lands on `error` and leaves the list alone
        - an unparseable error body is still an error, with no body
        - create() appends the created row
        - update() replaces exactly the row it changed
        - softDelete() and hardDelete() drop the row and hit different paths
        - a mutation the server answered without a body does not touch the list
        - loadTenantCounts() fills the map, and swallows its own failure
        - autoLoad fetches without being asked
    - usePlanVersions
        - the endpoint and the plan id are both required
        - load() reads the versions of that plan
        - a failed load says PlanVersions, not Plans
        - createDraft() appends the new version out of the mutation result
        - updateDraft() and publish() replace the version they addressed
        - discardDraft() removes it and terminateVersion() replaces it
        - every mutation that needs a body rejects when none arrives
        - autoLoad fetches without being asked
    - useBundles
        - the endpoint is required
        - load(), create(), update() and softDelete() keep the list in step
        - a failed load lands on `error`
        - autoLoad fetches without being asked
    - useBundleVersions
        - the endpoint and the bundle id are both required
        - createDraft() appends and updateDraft() replaces
        - publish() reloads, because it can supersede another version
        - discardDraft() removes the version from the list
        - a failed load says BundleVersions
        - autoLoad fetches without being asked
    - useCatalogEntries
        - the endpoint is required
        - load() reads capabilities, features and quotas in one go
        - one failing request fails the load, and the lists stay empty
        - reviewFeature() and reviewQuota() replace the entry they reviewed
        - the i18n and base editors address their own paths
        - every editor rejects when the answer carries no entry
        - syncDiscovery() posts the snapshot and reloads the three lists
        - autoLoad fetches without being asked
    - usePromotions
        - the endpoint is required
        - load(), create(), update() and remove() keep the list in step
        - a failed load lands on `error`
        - autoLoad fetches without being asked
    - useMarketingProjections
        - the endpoint is required
        - the query string carries only the filter parts that are set
        - setFilter() replaces the filter and reloads with it
        - create() reloads, because a new tuple can fall inside the filter
        - update() patches the row in place, remove() drops it
        - a mutation without a body rejects, and create() does not reload after it
        - a failed load lands on `error`
        - autoLoad fetches without being asked
- `packages/ui-vue/tests/composables.test.js`
    - usePublicBoot
        - initial state: boot=null, loading=false
        - load() fills boot.value
        - load() sets error on HTTP failure
        - loading state toggles correctly
    - useManifest
        - initial state: manifest=null
        - load() fills manifest
        - reload() discards cache + loads fresh
        - clearCache() sets manifest to null
- `packages/ui-vue/tests/maintenance-resource.test.js`
    - maintenanceResource
        - overview asks for the windows
        - announce posts the times and the message, and no second factor
        - reschedule patches the window, with its id escaped
        - cancel posts to the window
        - lock and unlock carry the second factor
        - an overview that answers nothing is an error, not an empty page
        - an overview that is not one is refused at the boundary, not handed to the page
        - every operation this descriptor declares has a case above
- `packages/ui-vue/tests/resources-match-the-composables.test.js`
    - the list descriptors match the list composables
        - ${resource.name}: ${testCase.name}
        - the list operation these cases drive is the one they name
    - plansResource matches usePlans
        - ${testCase.name} sends the same request
    - planVersionsResource matches usePlanVersions
        - ${testCase.name} sends the same request
    - the comparison itself
        - covers every operation both sides declare
        - terminate matches too, under the composable’s own name
        - the one header the two sides do not agree on
    - family.name
        - ${testCase.op} sends the same request
    - the comparison covers the whole roster
        - ${key}: every operation is driven by a case
- `packages/ui-vue/tests/resources-optional-arguments.test.js`
    - a list with no filter asks for no filter
        - promoCodes.list() sends a bare path
        - users.list() sends a bare path
        - marketing.listProjections() sends a bare path when nothing narrows it
        - tenants.list() asks for the first page at the default size
    - a publish with nothing overridden
        - planVersions.publish sends an empty object, not an absent body
        - bundleVersions.publish does the same
    - a discovery read with no tag to revalidate against
        - read() sends no If-None-Match
        - read(null) is the same request — that is how a forced reload is spelled
        - read(etag) revalidates
        - an unchanged snapshot is not re-read
        - a loaded snapshot carries the tag the next read revalidates with
        - a status that is neither 200 nor 304 fails rather than reading a body
        - a rescan that does not answer 200 or 201 fails the same way
    - an empty list answer is a list, not a null
        - ${def.key}.${op} answers []
- `packages/ui-vue/tests/settings-resource.test.js`
    - settingsResource
        - read asks for the settings
        - acknowledgeChange posts to the change, with its id escaped
        - a read that answers nothing is an error, not a page with no facts
        - every operation this descriptor declares has a case above
- `packages/ui-vue/tests/version-retirements-resource.test.js`
    - descriptor.name
        - list asks for every announcement
        - preview asks for the version, naming the replacement, both escaped
        - announce posts the replacement and what the operator was shown, with the second factor
        - a preview that answers nothing is an error, not an empty dialog
        - every operation this descriptor declares has a case above

<!-- END proof -->

### SC-UI-004 — Nothing is written until the person saves or publishes

🔵 _(Superseded on 2026-12-26 by `SC-UI-039`.)_ Editors keep unsaved work across the steps of a
wizard, and a step only moves on when the save actually succeeded — a rejected save used to look
exactly like a successful one.

_Source:_ release 1.0.0-rc.0

### SC-UI-005 — A failure appears where the person was looking

🟢 A page that could not load says so under its title; an action that failed inside an open dialog
says so in the dialog; only a failure with nothing on screen to attach to becomes a notification.
Never a notification for a failed load, and never one for something already visible.

_Source:_ `docs/explanation/design-guide.md`

<!-- BEGIN proof -->

_Tested by:_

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
- `packages/ui-vue/tests/component/a-pricing-field-is-saved-when-it-is-left.test.ts`
    - versions that cannot be read are said to be that, not to be missing
    - versions of one plan that cannot be read leave the other to be worked on
- `packages/ui-vue/tests/component/a-rename-needs-no-confirmation.test.ts`
    - features that the code says replace each other in a circle
        - are named on the plan’s page, which compares the keys as written
        - are named on the add-ons page, which asks to confirm
- `packages/ui-vue/tests/component/an-add-on-refused-says-why.test.ts`
    - a finding of the check
        - of a save that went through stands below the editor, with names for the keys
        - can be put away
        - that refused the save says what to correct, not only that something was found
        - that refused the publish says so in the dialog
        - with a code the catalog does not know keeps the server’s sentence
    - a refusal of the server
        - of the master data stands beside its button, and the entries stay
        - of a deletion is said on the page, and the add-on stays
    - master data refused after the operator moved on
        - to another add-on: said once, with the name of the one it is about
        - to another page: the same
    - a refusal that arrives after the operator moved on
        - to another add-on: said once, with the add-on and its version
        - to another version of it: the same
        - to another page: the same
        - nowhere else: it stands at the editor and is not said twice
    - a first version refused where the add-on has none yet is said there
    - versions that cannot be read offer no new one, which would copy nothing
    - what a draft and a scheduled version offer
        - a draft can be discarded
        - a version that is published already cannot, for the server refuses it
- `packages/ui-vue/tests/component/each-plan-keeps-its-own.test.ts`
    - a plan renamed and left at once
        - leaves the plan opened since on the page
        - leaves the list on the page
        - is told that it was refused, though the field is gone
        - is told so in the editor of the same plan too
- `packages/ui-vue/tests/component/error-state-outranks-the-accent.test.ts`
    - the accent label yields to the error state
        - the stylesheet the theme has to outrank really parsed
        - a focused valid field still gets the accent label
        - a focused invalid field keeps its negative label
        - an invalid field that was never focused keeps it too
        - a list item has no error state for the sibling rule to trample
- `packages/ui-vue/tests/component/the-plan-page-steps-aside-for-its-steps.test.ts`
    - a write the server refuses, in the review
        - says why a draft was not saved, and no longer once it is opened again
- `packages/ui-vue/tests/component/the-plans-page-says-what-is-true.test.ts`
    - versions that cannot be read
        - are not called none on the page of the plan
        - are not called none in the %s
        - of one plan leave the others as they are
- `packages/ui-vue/tests/component/the-plans-page-says-why-not.test.ts`
    - publishing says so in the dialog, which stays open
    - ending the sale says so in the dialog, which keeps the day
    - deleting a plan says so in the dialog
    - saving a draft says so in the review, which stays
    - discarding a draft says so in the dialog
    - creating a plan says so in the dialog, which keeps what was typed
    - renaming a plan says so at the name, which keeps what was typed
    - a 401 while the code is asked for
        - that names nothing says that the session may have ended
        - that names the code says only that
    - what somebody else removed
        - a plan is gone from the page, not only called so
        - a draft is gone from the list
    - a plan just deleted
        - is no longer the page that is shown
    - the last day of sale
        - may be today, and is sold until its end
        - %s is refused with the day as the language writes it
        - is not asked for where a version that follows sets it
- `packages/ui-vue/tests/use-bulk-publish.test.js`
    - useBulkPublish.run — parallel publishes
        - a refusal the platform knows is worded in the language of the interface

<!-- END proof -->

### SC-UI-006 — What a person is shown after a failure is what the failing side said

🟢 Not the diagnostic that helps a developer find it. The two are kept apart deliberately, so a
stack-shaped message never reaches a screen.

_Source:_ release 0.26.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/a-failed-request-is-read-once.test.js`
    - a request of the plan section that fails
        - with a coded refusal, carries the status, the code and the whole body
        - with the page of a proxy, carries the status, and neither the page nor what a parser or a
          second reading says of it
        - with a success that is a page of HTML, fails as an answer nothing can be read from
        - with a redirect nobody followed, fails rather than reading it as an answer
        - of a return, says the same of the same answers
    - what a parser says of a body that is not JSON is not the detail of a failure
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
- `packages/ui-vue/tests/use-bulk-publish.test.js`
    - useBulkPublish.run — parallel publishes
        - a failed item says what the server said, and never the body itself
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - a request that fails without a reason anybody worded
        - ${name}, where the terms would stand: a sentence, and the confirmation locked
        - on confirming: the sentence, and the terms as they stand when asked again
        - the subscription that cannot be read, in the language of the reader
        - the add-ons that cannot be read
- `packages/ui-vue-tenant/tests/component/plan-change-wizard.test.ts`
    - a preview or a change that fails says why
        - the preview, ${failed}
        - the change, ${failed}
- `packages/ui-vue-tenant/tests/component/the-configurator-sells-what-is-priced.test.ts`
    - a hook of the application that fails
        - ${name} — for the order and for the code
        - names a plan and a feature as the configurator shows them
        - an order refused for its code, ${name}

<!-- END proof -->

### SC-UI-007 — Loading, empty and error are handled deliberately on every screen

🟢 Through the same shared elements rather than a variant per page.

_Source:_ `docs/explanation/design-guide.md` · internal engineering guidelines

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/a-list-that-did-not-load-says-so.test.ts`
    - that loads is shown without a word about failure
    - that holds nothing says that it holds nothing
    - is read again on request, and then says nothing about the failure
    - count nothing where nothing was read
    - count nought where the list is empty
    - stays there when only the refresh fails
    - a failure to read is said once, in the page and not beside it
    - a promo code the server does not know is not there, which is no failure
    - reads the list again for what was typed, and for all once it is empty
    - that cannot be read leaves nothing of the list before it
    - the one sender a platform has
        - %s
    - a detail page reached under another address
        - forgets what went wrong with %s before
        - does not leave the first code under the address of the second that did not load
    - the pilots that end soon
        - could not be read: the page says so, and the pilots stay
        - are not asked for while the pilots themselves cannot be read
    - the scan of the catalogue
        - that failed is told apart from the lists that did not load, and both go with a second try
        - follows a second try that finds a project nobody scanned, once
        - is not run by a second try that finds a scanned project
- `packages/ui-vue/tests/component/a-promotion-is-created-and-deleted-on-the-price-page.test.ts`
    - deleting a promotion
        - refused, says why, keeps the row open and can be tried again
- `packages/ui-vue/tests/component/a-review-that-was-not-saved-says-so.test.ts`
    - that is saved stays, and the page says nothing
    - that was refused leaves the text of another field alone, and its save to come
    - both arrive where the second is due before the first is answered
    - the second arrives where the first was refused, and only the first is named
    - a text saved while the catalogue is read anew is still there for the next one
    - a list read after a text was saved is taken as it is
    - a text the server took although its answer failed outlasts a list read before it
    - all arrive where the operator left the page in between and came back
    - changes to two entries do not wait for each other
    - a refused text goes even where the entry cannot be read again
    - a save refused after the operator typed on leaves the newer text, whose own save decides
    - a list read before another text was saved does not take that text back
    - a refusal the page itself names is not said a second time
    - a decision on an entry
        - that was refused names the entry, and the entry stays as it was
        - of which the first is refused and the second saved names only the first
        - refused twice for two entries names both
        - that goes through the second time is no longer named
        - that the server took although its answer failed is shown as taken, and as nothing else
        - stands, where a text sent before it is answered only after it
        - is forgotten once the catalogue is read anew
        - is still named where reading the catalogue anew fails, beside that failure
        - refused while the catalogue is read anew is named after it
    - a text whose page was left before it was saved
        - and that is refused%s is named wherever the operator went
        - and that %s is not worth a word
- `packages/ui-vue/tests/component/an-operator-sends-a-payment-link.test.ts`
    - a payment link sent from the subscriber’s record
        - whose mail did not go out, and the record out of reach: the dialog stays with what was
          read last, and follows once it is read
- `packages/ui-vue/tests/component/an-operator-writes-off-an-invoice.test.ts`
    - an invoice written off from the subscriber’s record
        - without an answer, and the record out of reach too: the dialog keeps its sentence, its
          reason and the last amount, and follows once it is read
- `packages/ui-vue/tests/list-resource.test.js`
    - isSentInQuery — which values reach the server
        - the three spellings of "not filtered" are left out
        - the falsy values that are answers are not
    - listUrl
        - always states its page, first and in order
        - appends to an endpoint that already carries a query
        - serialises the filter after the pagination, in insertion order
        - omits the empty values and keeps the falsy ones
        - encodes with URLSearchParams — a space is a plus, not %20
    - filterQueryString — the endpoints that do not page
        - is empty when nothing survives the rule
        - leads with a question mark when something does
    - readListPage — both shapes real controllers answer with
        - a bare array reports the rows it sent
        - an envelope is read field by field
        - what the answer did not state stays absent
        - a body that is neither is an empty page, not a crash
        - an `items` that is not an array is not passed off as rows
    - the page bounds the admin API serves
        - a page below the first is the first
        - a fractional page is the one it is on
        - a page size stays inside 1..max
- `packages/ui-vue/tests/use-async-action.test.js`
    - useAsyncAction — the happy path
        - resolves what the action returned
        - passes every argument through
        - pending is true while in flight and false afterwards
        - runs onSuccess with the result, before run resolves
        - stays silent on success by default
        - notifyOn "both" raises the success message
        - a success message may be computed at call time
        - a success message is given what the call resolved, and an empty one announces nothing
    - useAsyncAction — failure
        - reports the failure in the result instead of throwing
        - a void action is still distinguishable — the whole reason for the shape
        - records the failure as an AdminError
        - clears pending even when the action throws
        - skips onSuccess
        - reports through the notify port, worded from the default catalog
        - what the server said outranks the catalog
        - errorMessage outranks both, and sees the AdminError
        - notifyOn "none" records the error without announcing it
        - without a notify port the failure is still recorded
    - useAsyncAction — overlapping invocations
        - pending stays true until the last one settles
    - useAsyncAction — a stale failure does not outlive a newer success
        - the older call failing last leaves no error behind
        - but a failure from the newest call is still recorded
    - useAsyncAction — a report cannot change what happened
        - a success toast that throws leaves the action successful
        - a successMessage that throws does the same
        - an error toast that throws still returns the action failure
    - useAsyncAction — the success continuation
        - a failing continuation fails the action, and says so only once
        - a continuation that succeeds still gets its success toast
    - useAsyncAction — the error ref over time
        - a later success clears an earlier failure
        - reset clears it without running anything
- `packages/ui-vue/tests/use-async-data.test.js`
    - useAsyncData — loading
        - starts at the initial value
        - loads on creation by default
        - immediate: false loads nothing until asked
        - does not block setup — nothing has loaded synchronously
        - pending is true while in flight
    - useAsyncData — failure
        - records the failure as an AdminError
        - puts the data back to initial rather than leaving stale rows
        - reload does not throw
        - clears pending even when the load throws
        - a later success clears the error
    - useAsyncData — overlapping loads
        - a superseded load does not overwrite the newer one
        - a superseded load does not clear pending while the newer one runs
        - a superseded load that FAILS does not wipe the page or raise its error
    - useAsyncData — watch
        - reloads when a watched source changes
        - a change keeps what was loaded until the new load answers
        - a watched source combines with immediate: false — the first load is the change
    - useAsyncData — subject
        - a change of subject drops what was loaded at once, so the previous one's never shows as
          the new one's
    - useAsyncData — refresh
        - that fails keeps what was loaded, and says why
        - that fails twice still keeps it, and one that succeeds replaces it and clears the error
        - that fails before anything was loaded leaves the initial value
        - leaves a reload that fails as it is: back to the initial value
        - superseded by a newer one, neither writes what it read nor raises its failure
        - never keeps what was loaded for another subject
        - does not keep what was loaded before a watched source changed
- `packages/ui-vue-tenant/tests/component/the-add-ons-dialog-names-no-number.test.ts`
    - the dialog of a tenant with no add-on to book, which asks for nothing
        - says so where %s

<!-- END proof -->

### SC-UI-008 — Equivalent actions behave the same everywhere

🟢 Delete, save, cancel, edit, back, filter, search, pagination, confirmation and validation errors
work the same way on every screen unless there is a stated reason not to.

_Source:_ internal engineering guidelines

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/action-registry.test.js`
    - ActionRegistry.get + dispatch
        - returns {def, handler} for a registered key
        - dispatch calls handler with input
    - ActionRegistry.get — error paths
        - ActionDefNotInManifestError for an unknown key
        - MissingHandlerError for a declared key without a handler
    - ActionRegistry.register — late binding
        - accepts handler registration for a declared key
        - rejects registration for non-declared keys
    - ActionRegistry — drift detection
        - listOrphanedDefs: manifest-declared actions without a handler
        - listOrphanedHandlers: registered handlers without a manifest def
- `packages/ui-vue/tests/pages-take-no-callbacks.test.js`
    - a page takes no callbacks
        - the guard reads every page in `src/pages/`
        - no prop in `src/pages/` is callable, and none exceeds the cap
        - the one exception says why, in its own source
    - the guard fails on what it forbids
        - an inline callback prop
        - a callback hidden behind a type alias — what a pattern cannot see
        - a sixth prop
        - an exception tag with no real reason
        - a declared exception passes
- `packages/ui-vue/tests/use-tenant-action-flow.test.js`
    - useTenantActionFlow — empty actions
        - actionsForRow returns [] when manifest is null
        - actionsForRow returns [] when tenants.actions is empty
    - useTenantActionFlow — flow order
        - Confirm → MFA → Handler in correct order
        - Confirm abort prevents MFA + Handler
        - MFA abort prevents Handler
    - useTenantActionFlow — capability and handler filter
        - hides action when requiredCapability is false in the manifest
        - hides action when no handler is registered in the actions map
        - visibleForRow filters row-specifically by capability+handler
        - availableActions is row-independent — Reactivate stays visible despite a sample row with
          isActive=true
        - availableActions statically filters disabled capabilities + orphan handlers
    - useTenantActionFlow — a handler that failed
        - says ${what}, and hands the error on
        - behind the second factor, says ${what}
        - without a second factor, a 401 that names nothing is the session
    - useTenantActionFlow — provider drift
        - throws when an action requires MFA but no mfa provider is set
        - throws when an action requires confirm but no confirm provider is set
        - orphanedDefs lists manifest actions without a handler

<!-- END proof -->

### SC-UI-009 — A destructive action says what it will destroy, by name

🟢 Not "Are you sure?" but "Delete API key 'Production Integration'? This action cannot be undone."

_Source:_ internal engineering guidelines

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/a-promotion-is-created-and-deleted-on-the-price-page.test.ts`
    - deleting a promotion
        - asks for it by name, in %s
        - puts no quotation marks around a name left empty
        - declined, deletes nothing and leaves the row open
        - confirmed, deletes that one and closes it
        - pressed twice before the answer, asks once
        - pressed again while the server deletes, deletes once
        - shows which one the server deletes, and still asks for another
        - is not asked for again after another tab was looked at meanwhile
        - leaves a row open that was opened while the server deleted the other
        - refused, says why, keeps the row open and can be tried again
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - an invoice cancelled from the subscriber’s record
        - names the invoice, and previews nothing before a reason is given
        - previews what the reason and the corrections would write, the record’s values offered
        - stops each correction where the platform would refuse that detail on any way in
        - stops the reason and the address to deliver to where the platform would refuse them
        - previews and announces a cancellation that leaves no replacement, naming no party for one
        - is confirmed behind the second factor with the preview’s digest, announced, and the
          invoices read again
        - goes back to what was entered, the preview discarded
        - refused because what it writes changed, shows the new preview to confirm again
- `packages/ui-vue/tests/component/an-operator-writes-off-an-invoice.test.ts`
    - an invoice written off from the subscriber’s record
        - names the invoice, the amount, what holds afterwards and the credit held open, and asks
          for a reason first
        - gives its reason an accessible name and description
        - is confirmed behind the second factor against the amount shown, announced, and the
          invoices read again
        - refused because the amount moved, says so, shows what it owes now and confirms against
          that
        - refused ${what}: the record shows the payment, and the dialog offers nothing to confirm
        - without an answer, and the record out of reach too: the dialog keeps its sentence, its
          reason and the last amount, and follows once it is read
        - refused, and only the ${unread} not read again: the dialog says so, and still names the
          open credit
        - is no longer asked for once another subscriber is on screen, and nothing of the one before
          is shown
        - is closed with the subscriber it was opened on, and does not open again on the next
        - refused with ${code} says why and until when, and keeps the dialog and its reason
- `packages/ui-vue/tests/component/ui-confirm-port.test.ts`
    - quasarConfirmOptions
        - carries the wording the page wrote, not a generic "are you sure"
        - a destructive action is coloured as one
        - tone defaults to primary — only the caller may call something destructive
        - both buttons are labelled, so neither reads "OK"
        - no prompt means no input — a plain confirm stays plain
        - a prompt carries its initial value and type
        - a prompt with no initial value starts empty and takes text
    - useSuperAdminConfirm
        - an app-provided port is the one that gets asked
        - without one, the Quasar implementation is the fallback — which still asks
        - a context from an older package version still resolves, because the key is Symbol.for
- `packages/ui-vue/tests/use-bulk-publish.test.js`
    - useBulkPublish.setItems
        - sets items with default status pending
    - useBulkPublish.run — parallel publishes
        - all successful → success count = 3, done=true
        - single error → success=2, failure=1, done=true
        - a failed item says what the server said, and never the body itself
        - a refusal the platform knows is worded in the language of the interface
        - a request that never arrived says so
        - the note is stored on each draft before that draft is published
        - a draft that did not take the note is not published, and the others are
        - without a note (${JSON.stringify(note)}) nothing is sent, and each item names its version
        - a second attempt › sends only what is not published yet
        - a second attempt › without a note leaves what is published as it is
        - a second attempt › sends nothing a second time that is on its way
        - a second attempt › says nothing of the first one while it runs
        - empty changeNote → all items failed
        - mfaCode sets X-Mfa-Code header
        - auth token is sent along
    - useBulkPublish — endpoint mapping
        - endpoints are called per kind
        - override endpoints configurable
    - useBulkPublish — progress
        - progress=0 for empty set
        - progress=0 before run, =1 after run

<!-- END proof -->

### SC-UI-010 — An action sits with the object it acts on

🟢 "Publish this version" does not share a footer with "delete this bundle and every version of it".
One releases a draft; the other destroys the thing.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/action-registry.test.js`
    - ActionRegistry.get + dispatch
        - returns {def, handler} for a registered key
        - dispatch calls handler with input
    - ActionRegistry.get — error paths
        - ActionDefNotInManifestError for an unknown key
        - MissingHandlerError for a declared key without a handler
    - ActionRegistry.register — late binding
        - accepts handler registration for a declared key
        - rejects registration for non-declared keys
    - ActionRegistry — drift detection
        - listOrphanedDefs: manifest-declared actions without a handler
        - listOrphanedHandlers: registered handlers without a manifest def
- `packages/ui-vue/tests/component/bundle-actions-belong-to-their-object.test.ts`
    - the version keeps its actions together
        - save and publish share one bar
        - discard stays with the draft state that offers it
        - nothing spans both columns any more
    - the bundle keeps its own
        - soft-delete is not among the version actions
        - it sits in the card header, named for a reader who cannot see icons
        - it is not a button inside a button
        - deleting does not also expand the row it removes
    - deleting asks through the platform, not through the browser
        - the confirm port decides, and window.confirm is never called
    - two forms in one panel say which one is waiting
        - a pristine form offers nothing to save
        - an edit shows the marker and enables the button
- `packages/ui-vue/tests/component/one-dialog-per-page-not-per-row.test.ts`
    - the one-time-password dialog is one dialog
        - the fixture renders several rows — without that this proves nothing
        - one instance exists, however many rows there are

<!-- END proof -->

### SC-UI-011 — A list says how many rows there are, or says it is showing what it received

🟢 It does not present the number of rows in hand as a total it cannot know.

_Source:_ release 0.26.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/batch-column-fetcher.test.js`
    - BatchColumnFetcher.fetchAll
        - 1 request per column with comma-separated tenantIds
        - paramStyle=repeat
        - Capability filter: insufficient columns are not fetched
        - empty tenantIds list → empty object, no request
        - the client's auth header reaches the request untouched
        - appends correctly to an endpoint with an existing query
    - BatchColumnFetcher — drift detection
        - per-Tenant placeholder in endpoint → BatchColumnDriftError
        - listDriftIssues collects all problematic columns
        - non-200 response throws an error naming column, endpoint and status
    - BatchColumnFetcher.eligibleColumns
        - returns only columns with a satisfied Capability
- `packages/ui-vue/tests/component/the-page-suite-finds-the-dashboard-distributions.test.ts`
    - the page suite finds the dashboard distributions where the page renders them
        - every distribution title answers the selector the suite ships
- `packages/ui-vue/tests/component/typed-lists-carry-their-row-type.test.ts`
    - useResourceList — the typed surface
        - hands a page its rows already typed, with no assertion at the call site
        - refuses the resources and operations that cannot answer with a page
- `packages/ui-vue/tests/list-resource.test.js`
    - isSentInQuery — which values reach the server
        - the three spellings of "not filtered" are left out
        - the falsy values that are answers are not
    - listUrl
        - always states its page, first and in order
        - appends to an endpoint that already carries a query
        - serialises the filter after the pagination, in insertion order
        - omits the empty values and keeps the falsy ones
        - encodes with URLSearchParams — a space is a plus, not %20
    - filterQueryString — the endpoints that do not page
        - is empty when nothing survives the rule
        - leads with a question mark when something does
    - readListPage — both shapes real controllers answer with
        - a bare array reports the rows it sent
        - an envelope is read field by field
        - what the answer did not state stays absent
        - a body that is neither is an empty page, not a crash
        - an `items` that is not an array is not passed off as rows
    - the page bounds the admin API serves
        - a page below the first is the first
        - a fractional page is the one it is on
        - a page size stays inside 1..max
- `packages/ui-vue/tests/use-api-list-shape.test.js`
    - useApiList response shape tolerance
        - Raw array `[{...}, {...}]` is consumed as items[]+total (array shape)
        - Wrapper object `{items, total, page, pageSize}` is supported the same way (wrapper shape)
        - Empty array → items=[], total=0
        - null/undefined body → items=[], no crash
- `packages/ui-vue/tests/use-api-list.test.js`
    - useApiList — autoLoad + reload
        - autoLoad triggers first request
        - autoLoad=false skips initial load
        - reload() makes an additional request
    - useApiList — Pagination
        - goToPage(N) → page param changes
        - setPageSize(N) → jumps to page 1
        - goToPage(0) → clamps to page 1
    - useApiList — Filter
        - filter values as query params, empty values omitted
        - endpoint with query string → correct separator
    - useApiList — Auth + Error
        - the client's auth header reaches the request untouched
        - non-200 → error.value set, items.value empty
- `packages/ui-vue/tests/use-resource-list.test.js`
    - useResourceList — the first load
        - asks the descriptor’s endpoint, which no caller had to supply
        - does not block setup — nothing has loaded synchronously
        - immediate: false loads nothing until asked
        - an opening page size is one request, not two
        - an opening page size past the cap is capped, not sent
    - useResourceList — the pagination it owns
        - goToPage moves the request and the ref
        - setPageSize returns to the first page
        - a page off the scale is clamped before it is sent
        - a changed filter reloads from the first page
        - a filter mutated in place is seen too
    - useResourceList — what the rows and the count say
        - a reported total is the total
        - an unreported total falls back to the rows in hand
        - a bare array — what the tenants controller actually answers — is rows and count
    - useResourceList — the state it delegates
        - a failure arrives as an AdminError carrying the status
        - a failure empties the table rather than leaving stale rows under it
        - a superseded load does not overwrite the newer one
    - useResourceList — the page the server actually served
        - a clamped page is adopted, so the next request asks for what is shown
        - an overdue answer moves neither the rows nor the paginator
        - an answer that says nothing about the page leaves the asked-for one
    - useResourceList — the failures it refuses to swallow
        - an operation the resource does not have fails by name, listing what there is
        - an operation named after an Object prototype key does not exist either
        - no registry in scope says so, in the registry’s own words
        - a filter that claims the pagination fails where it is written
        - a filter that gains one later fails on the next load, without a word for the operator
        - an empty or absent pagination key in the filter is not a claim

<!-- END proof -->

### SC-UI-012 — The interface works on desktop, tablet and phone

🟢 Every header control stays inside the viewport from the narrowest supported width. Where space
runs out, labels are dropped before controls are — nothing a person can press is removed. No
screen pushes the page sideways, except where horizontal scrolling is a deliberate part of a
component such as a wide table.

_Source:_ internal engineering guidelines · release 0.26.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/roster-primitives.test.ts`
    - AdminFieldGrid
        - the column count reaches the DOM, because the layout is CSS
        - a field carries its span, so one wide input can sit in a narrow grid
- `packages/ui-vue/tests/e2e/add-on-forms.spec.ts`
    - an amount is read whole at every width (${locale})
    - on a phone every control is as high as a finger needs
- `packages/ui-vue/tests/e2e/consumer-phone-margins.spec.ts`
    - leaves the screen to its content, and nothing leaves the screen
- `packages/ui-vue/tests/e2e/german-texts-fit.spec.ts`
    - the form of a promo code keeps its controls inside the dialog
    - the tiles of ${caseId} hold their labels
    - the line of ${caseId} holds both keys, in ${locale}
    - a reason of any length leaves the other columns in sight from 1440 on, in ${locale}
    - the rows of ${caseId} keep their parts apart, in ${locale}
    - ${caseId} stays inside the window, in ${locale}
    - words without a break stay in their row of ${caseId}
    - a name takes the line it needs before it breaks, in ${caseId}
- `packages/ui-vue/tests/e2e/plan-list.spec.ts`
    - nothing scrolls sideways or is cut off, from 320 to 1600 (${locale})
    - a card offers every action that can be taken, each as large as a finger
- `packages/ui-vue/tests/e2e/plan-versions.spec.ts`
    - nothing leaves its cell or breaks apart, from 320 to 1920 (${locale})
- `packages/ui-vue/tests/flex-direction-override.test.js`
    - a rule that changes flex-direction states its own main-axis alignment
        - the sweep found the stylesheets
        - no rule flips flex-direction while inheriting justify-content

<!-- END proof -->

### SC-UI-013 — A tenant-facing section can be embedded without adopting a UI framework

🟢 The plan section, the upgrade wizard and the add-on store render inside the integrator's own
application. For a developer evaluating SaaSiCat, "you also need this UI framework" is not a line
item on the decision — it is the end of it. A component that is a guest in somebody else's product
does not bring a framework with it.

_Source:_ ADR 0010 · #206

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/no-hardcoded-app-prefix.test.js`
    - Platform package: no hardcoded app URL prefixes
        - No composable/loader has `/api/(v1/)?{admin,billing}/...` as a default
    - Platform package: useTenants explicitly requires an endpoint
        - useTenants() WITHOUT the endpoint option throws with a clear error message
- `packages/ui-vue/tests/project-page-host.test.js`
    - createProjectPageHostRoute
        - returns a catch-all route with the ProjectPageHost component
        - path pattern can be overridden
        - does not match the empty /admin path so the dashboard redirect applies
    - ProjectPageHost — platform contract
        - exports SUPER_ADMIN_EXTENSIONS_KEY and SUPER_ADMIN_MANIFEST_KEY
        - ProjectPageHost is a defineComponent-compatible component
    - useSuperAdminManifest
        - returns null when no accessor was provided
        - returns the manifest value via a provided accessor
- `packages/ui-vue/tests/use-tenant-billing-url.test.js`
    - useTenantBilling URL construction
        - default apiPrefix is /billing (no /api prefix → no doubling)
        - custom apiPrefix /api/v1/billing is used 1:1 as sub-path (no /api adapter)
        - trailing slash in apiPrefix is normalized (no //billing)
        - plan preview, bundles and cancel all go under the same prefix
    - the version offer is read under the same prefix and answered as the offer itself
    - an add-on is cancelled naming the day the page showed, and none where it showed none
    - an offer is taken by posting the version shown, and the usage reloaded after
    - switchToReplacement posts the version shown to /billing/retirement/switch, then reloads
    - taking an offer or switching early sends the add-ons the page said end, also where it said
      none
    - taking an offer sends the kind of offer the page showed
    - switchBundleToReplacement posts the version shown to the booking’s switch, then reloads
    - acceptBundleVersionOffer posts the version shown to the booking’s offer, then reloads
    - useTenantBillingCatalog URL construction
        - default apiPrefix is /billing — catalog endpoints land under
          /billing/{plans,bundles,feature-registry}
    - the rhythm a bundle is booked in reaches the wire
        - an explicit cycle is sent by both the preview and the booking
        - omitting it sends no field at all, so the plan’s rhythm decides
        - a minimum term still travels, alone or beside a cycle
    - a plan change names the version its preview showed
        - the version goes into the body beside the plan and the rhythm
        - a change with no version to name sends none, rather than a null
        - the add-ons the preview said end go beside it, an empty list too
    - a booking or the undoing of a cancellation names the add-ons the page said end
        - a booking sends them beside the rhythm, and the preview never does
        - undoing a cancellation sends them where the page named them, and an empty body where it
          did not
- `packages/ui-vue-tenant/tests/component/tenant-primitives.test.ts`
    - the tenant button is a button
        - it renders a native button that does not submit
        - an accessible name from the call site lands on the button itself
        - a click listener from the call site reaches the button
        - the two axes are independent
    - a running button says so and stays readable
        - loading disables the button and marks it busy
        - the ring is added beside the label, not instead of it
        - a disabled button is not a busy one
    - the card primitives are one element each
        - %s renders its slot inside one classed element
    - the spinner respects a reduced-motion preference
        - the default animation turns
        - a reduce block replaces the turn for the spinner
- `tests/the-tenant-package-needs-no-quasar.test.js`
    - the tenant package needs no Quasar
        - there is a source tree to judge
        - no dependency field names it
        - the keywords do not advertise it
        - nothing in the source imports it
        - no template writes a Quasar component
        - no template writes a class Quasar defines

<!-- END proof -->

### SC-UI-014 — The administration brings its own UI framework

🟢 It is the application SaaSiCat hands over and it owns its own page, so the integrator installs one
package and nothing else — no framework, no build plugin, no stylesheet compiler. The framework's
own global stylesheet stays an import the integrator writes, because bundling it would mean they
could no longer decline it.

_Source:_ ADR 0011 · #207

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/theme-layer-discipline.test.js`
    - the token layers only point one way
        - the sweep reached all four layers
        - the sweep reached the inline styles too
        - the audit's Quasar palette is Quasar's
        - the audit's idea of a Quasar component is Quasar's
        - L1 primitives reference nothing
        - L2 roles contain no colour literal
        - L3 component sheets contain no colour literal
        - L3 component sheets do not reach past the roles into the palette
        - every font-size names a step of the type scale
        - the package does not use its own deprecation shims
        - every token used without a fallback is declared
        - a foreground role is never used as a background
        - surfaces that do not follow the theme use only roles that do not flip
        - pages and components do not reach past the roles into the palette
        - no rule paints --sa-color-accent as text on an accent surface
- `tests/a-generated-admin-imports-every-stylesheet.test.js`
    - every entry point imports the stylesheets the package publishes
        - the export map still publishes stylesheets
        - ${label} imports all of them
        - ${label} loads the theme after Quasar's stylesheet
        - ${label} takes them from this package, not from Quasar
- `tests/quasar-colours-resolve-to-the-theme.test.js`
    - quasar colours resolve to the theme
        - the sources actually paint Quasar colours
        - no page paints a Quasar palette rung the theme cannot move
        - every painted colour is one the platform decides
        - the neutral greys do not grow
        - every linked tone is a role the theme declares
    - the guides name the role the bridge actually reads
        - the guides show some overrides
        - every role the bridge links is one a guide tells you to override

<!-- END proof -->

### SC-UI-015 — One colour makes the administration look like the integrator's product

🟢 The brand colour is a single value passed at start-up and it moves everything that follows from
it. Asking an integrator to restate the status colours as well is how those drifted: a scaffolded
warning colour once sat at 2.15:1 beside a platform role painting 4.8:1.

_Source:_ ADR 0011 · `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/brand-colour-reaches-both-namespaces.test.ts`
    - the brand colour replaces $primary
        - it lands on the document element, not the body
        - an app that names no colour leaves the variable alone
        - the colour is also handed to the components as part of the brand
    - disposing gives the document back
        - a shell that set a colour removes it again
        - a host value marked !important keeps its priority
        - our own writes claim no priority of their own
        - a value the host set itself is put back, not deleted
        - a shell that named no colour touches nothing on the way out
    - the theme declares the link the option relies on
        - the accent role reads Quasar’s variable
    - the status tones follow the roles instead of being restated
        - the shell writes no status colour of its own
        - the theme hands Quasar the filled role, in both schemes
- `packages/ui-vue/tests/design-token-budget.test.js`
    - design-token budgets
        - the audit reaches the source tree
        - the inline-style sweep reads a fixture it cannot miss
        - a CSS-wide keyword is not a typographic value
        - a palette prop counts on a Quasar component and nowhere else
        - ${metric} does not grow (floor ${floor} — ${why})
        - ${metric} baseline has not overshot its floor
- `packages/ui-vue/tests/identity-accents-match-theme.test.js`
    - the identity ramp is one ramp
        - the resolver reaches a hex at all
        - both halves are the same length
        - every stored value is what its role resolves to in the light theme
        - the neutral matches too
    - the exemption cannot become a dumping ground
        - every hex in the file is one of the ramp values
    - a stored colour fits what the API accepts
        - ${label} is concrete, not a token reference
        - ${label} fits the promotion column
- `packages/ui-vue/tests/login-branding.test.js`
    - resolveLoginBranding — boot values win, app branding fills in
        - a complete boot response is used as-is
        - production is not shown as an environment badge
    - resolveLoginBranding — malformed boot must not take the card down
        - ${name}: falls back instead of throwing
        - without boot and without app branding the card still renders
        - empty strings from boot do not blank the card
    - isProductionBoot — the dev-credentials guard
        - true only for an explicit production environment
        - a malformed payload is not treated as production
        - other environments are not production
- `packages/ui-vue/tests/scaffolder-brand-defaults.test.js`
    - the visual fixture brands itself like a scaffolded app
        - both declarations are found
        - they are the same colour
        - the fixture declares no palette of its own
- `tests/quasar-colours-resolve-to-the-theme.test.js`
    - quasar colours resolve to the theme
        - the sources actually paint Quasar colours
        - no page paints a Quasar palette rung the theme cannot move
        - every painted colour is one the platform decides
        - the neutral greys do not grow
        - every linked tone is a role the theme declares
    - the guides name the role the bridge actually reads
        - the guides show some overrides
        - every role the bridge links is one a guide tells you to override
- `tests/token-audit-template-scan.test.js`
    - a colour written as paint is found
        - a static style attribute
        - a bound style with a literal fallback
        - an SVG paint attribute
        - a functional notation with literal channels
        - a named colour is a literal too
        - a named colour BARE in an SVG paint attribute
        - a named colour as a string inside a bound paint attribute
        - the two halves do not report the same colour twice
        - `color` inside SVG is paint
        - the namespace, not the tag name — a bare &lt;g&gt; is not SVG
        - `color` on the SVG elements a tag list forgets
        - every CSS named colour, not the obvious eighteen
        - a longer keyword is not read as the shorter one inside it
        - several literals in one binding
        - a literal nested deep in the tree
        - a literal AFTER a nested &lt;template&gt;
    - everything else a # means in a template stays silent
        - a hex in template TEXT is content, not paint
        - a pull-request number in an HTML comment
        - a slot shorthand that happens to spell a colour
        - an input mask
        - an anchor href
        - a Quasar `color` prop names a palette entry, not a colour
        - a var() is the goal, not a finding
        - a functional notation with a var() channel is a token in use
        - a binding that carries data rather than a literal
        - the SVG keywords that are not colours
        - a paint-server reference is an address, not a colour
        - a CSS function name is case-insensitive
        - a comment in a style attribute is prose, not paint
        - a colour beside a comment is still found
        - a modern colour function is a literal too
        - a named colour in any property that paints
        - a colour WORD where the property names something
        - a custom property holding a literal is NOT excused
        - an asset URL that spells a colour is an address
        - a hyphenated identifier that begins with a colour name
        - a colour function written in capitals
        - a real colour beside a paint-server reference is still found
        - a word that merely contains a colour name is not one
        - a dynamic directive argument does not throw
    - the other blocks belong to the other categories
        - a &lt;style&gt; block is not a template finding
        - a &lt;script&gt; block is not a template finding
    - null and empty mean different things
        - a file that is not an SFC is null, not empty
        - an SFC with no template at all is null
        - an SFC the parser cannot read is null, not empty
        - a template that parses and holds nothing is empty, not null
    - the line is the line the literal is on
        - a literal on the third line of the template
        - a binding spread over several lines points at the literal
    - blanking a string an expression only compares
        - the text keeps its length, so every offset still points where it did
        - a comparison between two literals is left alone
    - what the comparison blanking deliberately does not do
        - a path it cannot cross is kept, because it cannot tell
        - but a name inside another string is not a use of it
    - counting a name in an expression
        - a name is bounded by the alphabet it is written in
        - a trailing ! ends the name, and only `!.` carries it onwards
        - and the literal survives, because the class is rendered
    - the font shorthand hides three scales behind one property
        - a size, a weight or a leading in it is a literal
        - a tokenized shorthand is not
        - a number in the family name is a name, not a size
    - an inline style is a stylesheet fragment
        - a static style attribute is a fragment
        - several attributes, in template order
        - a bound :style is NOT a fragment
        - an attribute that is not `style` is not a fragment
        - null and empty still mean different things
        - a bound style that is one string literal is inline CSS too
        - the line is the line the attribute value starts on
    - a Quasar palette class is a colour decision
        - a static class list
        - a bound class list holds its literals as strings
        - a brand or status name, not only a palette hue
        - a two-word hue is read whole
        - a string the list COMPARES is not a class it renders
        - a name compared twice is still only compared
        - an optionally chained name is one name, not its last segment
        - and a name carrying a dollar sign is still one name
        - but a literal the comparison can render is kept
        - and grouping around the operand does not save it
        - the branch a comparison SELECTS is still a class
        - a class that merely ends in a palette word is not one
        - a rule ABOUT the class is not a use of it
        - blanking a compared string does not move the line after it
        - null and empty still mean different things
    - a Quasar palette prop is the same colour decision
        - a static prop
        - the two halves a component paints
        - a brand or status name, not only a hue
        - a bound prop holds its literals as strings
        - a string the binding COMPARES is not a palette name it emits
        - a binding that names nothing is not a finding
        - a nested object is configuration, not props
        - every prop that ends in -color on a Quasar component is one
        - the object form of v-bind is read like the arg form
        - a value outside the palette is not a palette finding
        - a two-word hue is read whole, with its shade
        - a value that merely begins with a palette word is not one
        - an attribute that is not a colour prop is not read
        - `color` inside SVG belongs to the paint category
        - the class form belongs to the class category
        - a comment in a binding is prose, not a palette
        - null and empty still mean different things
        - the line is the line the value sits on
    - the vocabulary is data, the pattern is the shape
        - a prop in palette shape but not in the palette is not counted
        - a rejected quoted word does not swallow the accepted one after it
        - named colours are ASCII case-insensitive, as CSS keywords are

<!-- END proof -->

### SC-UI-016 — Light and dark are both shipped, and a person can pick

🟢 Or follow whatever their system says. Two installations sharing one address do not inherit each
other's pick.

_Source:_ #137 · ADR 0009

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/theme-bootstrap.test.ts`
    - the bootstrap and an already-chosen theme
        - Quasar's configured dark mode survives the bootstrap
        - an explicit scheme still outranks what Quasar was set to
        - Quasar's configured LIGHT mode survives a dark machine
        - the machine still decides when Quasar says 'auto'
        - Quasar's 'auto' stays 'system' rather than freezing
        - with no dark configuration at all, the theme is left on system
        - Quasar's own toggle is carried back into the theme
        - the two directions do not chase each other
        - a 'system' pick survives the bridge's own round trip
        - Quasar's 'auto' comes back as 'system', not as a frozen value
        - a hard pick that agrees with the machine is still a pick
        - 'system' still follows the machine once the bridge has written to Quasar
        - dispose() stops the bridge writing to the document
- `packages/ui-vue/tests/component/theme-switcher.test.ts`
    - ThemeSwitcher visibility
        - renders when the shell provides a theme
        - renders nothing when the app opted out
        - a context from an older package version still shows it
        - a catalog from an older package version renders instead of throwing
    - ThemeSwitcher contents
        - the button names the active scheme
        - 'system' is named as itself, not as what it resolves to
        - an unknown active scheme falls back to its value instead of blanking
        - the accessible label comes from the catalog
        - all three schemes become menu entries
    - ThemeSwitcher selection
        - picking an entry writes the shared scheme
        - picking 'system' stores 'system' rather than what it resolves to
        - only the active entry carries the check mark
- `packages/ui-vue/tests/e2e/consumer-dialogs-wear-the-theme.spec.ts`
    - a page's dialog and its fields wear the theme
    - the list of a dialog's select wears the theme
- `packages/ui-vue/tests/identity-accents-match-theme.test.js`
    - the identity ramp is one ramp
        - the resolver reaches a hex at all
        - both halves are the same length
        - every stored value is what its role resolves to in the light theme
        - the neutral matches too
    - the exemption cannot become a dumping ground
        - every hex in the file is one of the ramp values
    - a stored colour fits what the API accepts
        - ${label} is concrete, not a token reference
        - ${label} fits the promotion column
- `packages/ui-vue/tests/theme-reaches-every-page.test.js`
    - the theme reaches every page it ships
        - the reach markers are derivable from the stylesheets
        - a marker that exists only inside a comment does not count
        - every standard page renders a node inside that reach
- `packages/ui-vue/tests/theme-token-parity.test.js`
    - light and dark declare the same roles
        - the files were actually read
        - every light role has a dark counterpart, and the reverse
        - the theme fires only on a signal the application sent
        - no role is declared twice within one theme
- `packages/ui-vue/tests/use-sa-theme.test.js`
    - createSaTheme
        - defaults to 'system'
        - an explicit scheme resolves to itself
        - without matchMedia, 'system' resolves to light
        - 'system' follows the operating system, and keeps following it
        - an explicit pick outranks the operating system
        - the picked scheme is written to storage
        - a stored pick outranks the app default
        - a corrupt stored value falls back to the app default
        - persist: false neither reads nor writes storage
        - an app-supplied Ref is used as-is and is not persisted
        - dispose() ends the operating-system subscription
        - dispose() is idempotent and stops persisting
        - a stored pick does not overrule an app-supplied Ref
    - the switcher the theme offers
        - the switcher is on by default
        - an app can turn it off
        - a readonly scheme turns it off on its own
        - it offers exactly the three schemes, in a stable order
    - the persisted key
        - two apps on one origin can keep their picks apart
        - a prefixed app reads back its own pick, not the unprefixed one
        - the key itself is unchanged
    - useSaTheme
        - outside a shell it returns a shared, unpersisted instance
        - the injection key is a global symbol
- `tests/a-role-that-is-read-is-defined.test.js`
    - a role that is read is a role the theme defines
        - both sides of the comparison were actually read
        - the definitions reach the scale, not only the colours
        - the reads reach the two files the defect shipped in
        - no role is read that the theme leaves undefined
        - the rule is not vacuous: an undefined role is reported, with its line
        - and a role the theme defines is not reported
        - a fallback answers for the role it stands in for
        - a nested read is a read of its own
        - a role named in a comment is not a read
        - a comment above a read does not move its line
        - the import graph is followed, not guessed

<!-- END proof -->

### SC-UI-017 — A confirmation shows the answer to the question actually being asked

🟢 While a new answer is on its way, the previous one is not left on screen to be confirmed. A reader
could otherwise tick "I understand this happens on 1 January" and get something else, and the
screen and the invoice would describe different events.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-cancellation-takes-back-the-rest.test.js`
    - what the operator is shown is what is written
        - the preview names the entries, writes none, and the cancellation writes those
        - a minute later it is the same preview; ended in between, it is refused with the new one
        - a minute later the digest of a preview that moves the account holds
        - the audit log names each entry
- `packages/nest/tests/an-operator-brings-a-deletion-forward.test.js`
    - what changed since the preview
        - ${what}: refused with the preview as it stands, which then begins it
        - not the time, nor the order the application lists its lines in
        - a confirmation that names ${JSON.stringify(previewDigest)} as its preview
        - the preview of another tenant begins nothing, for either
- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - the preview route
        - answers what the cancellation would write, and writes nothing
        - of an invoice there is not is refused as none
    - a cancellation held to the preview the operator confirmed
        - is written where it would write what the preview showed
        - names the same preview by the same digest at another moment of its day, and another the
          next day
        - is refused with another preview’s digest, with the preview as it stands, and nothing is
          written
        - is refused where a payment came in after the preview, with the preview that counts it
        - is refused where the legal name was corrected after the preview, though no amount moved
- `packages/nest/tests/an-operator-deletes-a-held-tenant-past-its-day.test.js`
    - what holds the tenant changes after the operator looked
        - ${what} ${moment.when}: refused with the preview as it stands, which then begins it
        - the day came since: what was shown as early is due now, and is confirmed as that
        - a confirmation that cannot be written begins nothing and audits nothing, and the next one
          begins it
- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - a tenant that changed since the operator looked
        - is refused with the preview as it stands, which then deletes it without looking again
        - of which the application does not say what it keeps is neither shown nor deleted, and
          nobody reads its answer
- `packages/ui-vue/tests/an-operator-cancels-an-invoice.test.js`
    - cancelling an invoice
        - previews what the input would write, and that is the second step
        - a refused preview rejects with the refusal, and the first step stays
        - asks nothing of an input that gives no reason
        - going back discards the preview, and an answer still on its way is dropped
        - a refusal of a question no longer asked is dropped, not shown against the one on screen
        - is confirmed behind the second factor with the request previewed and its digest,
          announced, and read again
        - announces a cancellation that left no replacement as one
        - sends what the preview answered, not what was entered after it
        - for the invoice it was confirmed on, though another is opened during the second factor
        - stepped back from at the second factor stays on its preview, cancelling nothing
        - refused because what it writes changed shows the new preview to confirm, and nothing else
        - confirmed again after such a refusal, carries the digest of the new preview
        - refused otherwise rejects with the refusal, and keeps the preview it was refused on
        - opened on another invoice starts afresh
        - asks nothing while a line owed in part says no amount
        - sends the lines the operator named with the request it previews
- `packages/ui-vue/tests/an-operator-deletes-a-tenant.test.js`
    - what stands after the server refused a confirmation
        - the preview it computed anew, where what was shown changed
        - the refusal in place of what could be confirmed, where the tenant cannot be deleted any
          more
        - ${what} changes nothing of what is shown
    - reading what the deletion would do
        - opening asks for the preview of the tenant, and shows nothing until it is there
        - says how it is meant: as offered until the preview answers, then as the preview says
        - a preview that fails is an error, and asking again shows it
        - a refused preview is shown as that, and where the deletion stands is read again
        - asking again leaves no earlier answer on screen meanwhile
        - opened a second time it is empty, and a late answer to the first opening does not count
        - what the first opening showed is not there while the second asks
    - deleting the tenant
        - what changed since is shown in place of it, and the kind and the reason stay
- `packages/ui-vue/tests/an-operator-sends-a-payment-link.test.js`
    - sending a payment link
        - the dialog shows the invoice as the record reads it now, and as it was opened where it
          reads none
- `packages/ui-vue/tests/an-operator-writes-off-an-invoice.test.js`
    - writing off an invoice
        - is confirmed behind the second factor against the amount shown, announced, and read again
        - refused because the amount moved shows what the invoice owes now, where the record cannot
          be read again
        - confirmed again after such a refusal, is confirmed against the new amount
        - refused ${what}, has the record read again once and is confirmed against what it reads
        - refused for an invoice that ${what}, can be confirmed no more, and asks nothing
        - refused with an amount the record could not be read after, follows the record once it is
          read
        - sends the amount that stood in the dialog when it was confirmed, though the record is read
          meanwhile
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - an invoice cancelled from the subscriber’s record
        - names the invoice, and previews nothing before a reason is given
        - previews what the reason and the corrections would write, the record’s values offered
        - stops each correction where the platform would refuse that detail on any way in
        - stops the reason and the address to deliver to where the platform would refuse them
        - previews and announces a cancellation that leaves no replacement, naming no party for one
        - is confirmed behind the second factor with the preview’s digest, announced, and the
          invoices read again
        - goes back to what was entered, the preview discarded
        - refused because what it writes changed, shows the new preview to confirm again
    - what else of the account an invoice cancelled from the subscriber’s record moves
        - is shown before the second factor, each with its amount, why and its days
        - is not mentioned where nothing else moves
- `packages/ui-vue/tests/component/an-operator-deletes-a-tenant.test.ts`
    - confirming
        - what changed since is shown in its place and said so; kind, reason and name stay
    - opened again
        - it is empty, and asks the server anew
        - another tenant under the same page has the dialog of neither
- `packages/ui-vue/tests/component/an-operator-sends-a-payment-link.test.ts`
    - a payment link sent from the subscriber’s record
        - is not sent before the operator read what it asks for, whom it goes to and who can pay
        - shows what the invoice owes once the record is read again behind the dialog
- `packages/ui-vue/tests/component/an-operator-writes-off-an-invoice.test.ts`
    - an invoice written off from the subscriber’s record
        - is confirmed behind the second factor against the amount shown, announced, and the
          invoices read again
        - refused because the amount moved, says so, shows what it owes now and confirms against
          that
        - refused ${what}: the record shows the payment, and the dialog offers nothing to confirm
        - without an answer, and the record out of reach too: the dialog keeps its sentence, its
          reason and the last amount, and follows once it is read
        - refused, and only the ${unread} not read again: the dialog says so, and still names the
          open credit
- `packages/ui-vue/tests/component/ui-confirm-port.test.ts`
    - quasarConfirmOptions
        - carries the wording the page wrote, not a generic "are you sure"
        - a destructive action is coloured as one
        - tone defaults to primary — only the caller may call something destructive
        - both buttons are labelled, so neither reads "OK"
        - no prompt means no input — a plain confirm stays plain
        - a prompt carries its initial value and type
        - a prompt with no initial value starts empty and takes text
    - useSuperAdminConfirm
        - an app-provided port is the one that gets asked
        - without one, the Quasar implementation is the fallback — which still asks
        - a context from an older package version still resolves, because the key is Symbol.for
- `packages/ui-vue/tests/use-dialog.test.js`
    - the dialog is announced as one
        - the panel carries the modal role and is named by its heading
    - focus enters and comes back
        - opening moves focus into the panel
        - closing puts focus back where it was
        - a trigger that is gone by then leaves focus at the document body
        - unmounting while open still gives the focus back
    - the trap keeps tab inside the panel
        - tab from the last control wraps to the first
        - shift+tab from the first control wraps to the last
        - shift+tab from the panel itself wraps to the last control
        - a tab from outside the panel is pulled back in
        - a panel with nothing tabbable keeps the caret on itself
    - escape and the backdrop
        - escape asks the caller to close
        - a persistent dialog ignores escape
        - a click on the backdrop closes, a click in the panel does not
        - a persistent dialog ignores the backdrop too
        - a closed dialog no longer answers escape
    - the page behind does not scroll
        - the lock is taken while open and given back on close
        - an inner dialog closing does not give the page back to the outer one
    - the panel can be teleported somewhere other than body
        - the default is body
        - a host that names a container gets it
- `packages/ui-vue-tenant/tests/component/tenant-dialogs.test.ts`
    - the dialog shell names itself
        - the panel is a modal named by its own heading
        - a persistent dialog still renders a way out
        - a closed dialog renders nothing at all
        - the close control asks the caller to close
    - the bundle preview reaches the shell
        - its title and the bundle label both reach the head
        - the footer confirm carries the action, and blockers disable it
        - while it loads, the ring is decoration and the sentence carries the news

<!-- END proof -->

### SC-UI-018 — Where two answers are outstanding, the current question's answer wins

🟢 Not the one that happens to arrive last. A slower response is not necessarily the older one, and
prices resolved against a plan the tenant has since left are not stale — they are about a
different question.

_Source:_ #212

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/a-hold-is-released-knowing-what-is-deleted.test.js`
    - one answer is given at a time
        - a second one asked for meanwhile takes the place of the first
        - one whose page was left meanwhile is not given
- `packages/ui-vue/tests/component/a-tenant-action-says-what-it-lets-be-deleted.test.ts`
    - a dialog closed before the deletion was read
        - says of the next tenant what is so for that one
        - says nothing in the dialog of an action that takes no hold away
- `packages/ui-vue/tests/component/ui-confirm-port.test.ts`
    - quasarConfirmOptions
        - carries the wording the page wrote, not a generic "are you sure"
        - a destructive action is coloured as one
        - tone defaults to primary — only the caller may call something destructive
        - both buttons are labelled, so neither reads "OK"
        - no prompt means no input — a plain confirm stays plain
        - a prompt carries its initial value and type
        - a prompt with no initial value starts empty and takes text
    - useSuperAdminConfirm
        - an app-provided port is the one that gets asked
        - without one, the Quasar implementation is the fallback — which still asks
        - a context from an older package version still resolves, because the key is Symbol.for
- `packages/ui-vue-tenant/tests/component/a-preview-in-flight-blocks-the-confirmation.test.ts`
    - while a replacement preview is on the wire
        - the answer to the abandoned question is taken off the screen
        - and the confirmation cannot be given
    - when the answers come back out of order
        - the outdated one does not install itself
- `packages/ui-vue-tenant/tests/component/the-latest-question-wins.test.ts`
    - only the current question commits its answer
        - a slower earlier answer does not overwrite a faster later one
        - answers in order still commit only the last
        - a single question commits, so the guard does not swallow the normal case
        - a superseded call resolves rather than hanging

<!-- END proof -->

### SC-UI-019 — A row that opens is a control

🟢 Operable from the keyboard, announced as expandable, and controls inside its header do not toggle
it on the way past. The page decides which row is open, so opening one can close another and load
what it needs.

_Source:_ #133 · `docs/explanation/design-guide.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/admin-accordion.test.ts`
    - the trigger is a control, not a div that listens
        - it is a button, and one that does not submit
        - aria-expanded says which state it is in
        - aria-controls names the body that is actually there
        - the body names the trigger back
        - two instances on ONE page do not share their ids
        - a disabled row is inert and says so
    - the page owns the state
        - the body is absent while closed, not merely hidden
        - a click asks for the opposite, and changes nothing by itself
        - an open row asks to close
    - a control in the header is not part of the trigger
        - it renders outside the button
        - clicking it does not toggle the row
        - nothing is rendered for it when the slot is unused
    - the badge is the component, the glyph is the page
        - the page supplies a glyph and the component supplies the frame
        - a row whose state the badge should report says so
        - no badge is drawn for a row that has no glyph
        - the badge sits inside the trigger, unlike the actions
- `packages/ui-vue/tests/component/disclosures-open-what-they-say.test.ts`
    - a promotion row opens its editor
        - the row is a button that says whether it is open
        - clicking one row opens that row, and only that one
        - clicking the open row closes it again
        - the timeline bar that opens the same row is a control too
    - the advanced section of the promo-code form opens
        - the toggle is a button that says whether it is open
        - the backend-only fields appear once it is open
        - the toggle asks its owner rather than deciding
    - the promotions tab is a reactive form, not a snapshot
        - an edit in the open editor reaches the update handler
    - a marketing row opens its editor from anywhere but its fields
        - the plan cell is the keyboard path, and says what it controls
        - a click on a cell that holds no control opens the row
        - a click on a field in the row does not
        - the handle moves the row with the arrow keys
        - the arrow keys stop at the ends of the list
        - a drag from the first row to the second reports that move
        - a drag downwards lands where the pointer is, not one row further
        - a twitch inside the dragged row is not a move
        - a drag upwards lands where the pointer is
        - a drag released where it started reports nothing
        - a row that cannot be written is not part of the order
        - a row without a live version has no handle
        - a focusable ancestor does not silence the row
        - the plan cell opens the row exactly once
- `packages/ui-vue/tests/component/the-menu-opens-one-section-at-a-time.test.ts`
    - the menu of the administration
        - heads its sections with buttons that say what they open
- `packages/ui-vue/tests/e2e/consumer-shell-drawer.spec.ts`
    - open and close by keyboard, with the focus in sight

<!-- END proof -->

### SC-UI-020 — A page never takes the whole screen down because data arrived in an unexpected shape

🟢 A malformed payload leaves a page that says so, not a blank content area beside a working shell.

_Source:_ release 0.24.1

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/a-tenant-is-told-of-a-withdrawn-feature.test.js`
    - reading the withdrawals
        - a list of something else is an error, not withdrawals to draw
- `packages/ui-vue/tests/component/feature-withdrawals-page.test.ts`
    - FeatureWithdrawalsPage
        - a resource of the application’s own that answers another shape does not take the page down
- `packages/ui-vue/tests/component/maintenance-page-and-lock-banner.test.ts`
    - MaintenancePage
        - a resource of the application’s own that answers another shape does not take the page down
- `packages/ui-vue/tests/maintenance-resource.test.js`
    - maintenanceResource
        - an overview that is not one is refused at the boundary, not handed to the page
- `packages/ui-vue/tests/use-async-action.test.js`
    - useAsyncAction — the happy path
        - resolves what the action returned
        - passes every argument through
        - pending is true while in flight and false afterwards
        - runs onSuccess with the result, before run resolves
        - stays silent on success by default
        - notifyOn "both" raises the success message
        - a success message may be computed at call time
        - a success message is given what the call resolved, and an empty one announces nothing
    - useAsyncAction — failure
        - reports the failure in the result instead of throwing
        - a void action is still distinguishable — the whole reason for the shape
        - records the failure as an AdminError
        - clears pending even when the action throws
        - skips onSuccess
        - reports through the notify port, worded from the default catalog
        - what the server said outranks the catalog
        - errorMessage outranks both, and sees the AdminError
        - notifyOn "none" records the error without announcing it
        - without a notify port the failure is still recorded
    - useAsyncAction — overlapping invocations
        - pending stays true until the last one settles
    - useAsyncAction — a stale failure does not outlive a newer success
        - the older call failing last leaves no error behind
        - but a failure from the newest call is still recorded
    - useAsyncAction — a report cannot change what happened
        - a success toast that throws leaves the action successful
        - a successMessage that throws does the same
        - an error toast that throws still returns the action failure
    - useAsyncAction — the success continuation
        - a failing continuation fails the action, and says so only once
        - a continuation that succeeds still gets its success toast
    - useAsyncAction — the error ref over time
        - a later success clears an earlier failure
        - reset clears it without running anything
- `packages/ui-vue/tests/use-async-data.test.js`
    - useAsyncData — loading
        - starts at the initial value
        - loads on creation by default
        - immediate: false loads nothing until asked
        - does not block setup — nothing has loaded synchronously
        - pending is true while in flight
    - useAsyncData — failure
        - records the failure as an AdminError
        - puts the data back to initial rather than leaving stale rows
        - reload does not throw
        - clears pending even when the load throws
        - a later success clears the error
    - useAsyncData — overlapping loads
        - a superseded load does not overwrite the newer one
        - a superseded load does not clear pending while the newer one runs
        - a superseded load that FAILS does not wipe the page or raise its error
    - useAsyncData — watch
        - reloads when a watched source changes
        - a change keeps what was loaded until the new load answers
        - a watched source combines with immediate: false — the first load is the change
    - useAsyncData — subject
        - a change of subject drops what was loaded at once, so the previous one's never shows as
          the new one's
    - useAsyncData — refresh
        - that fails keeps what was loaded, and says why
        - that fails twice still keeps it, and one that succeeds replaces it and clears the error
        - that fails before anything was loaded leaves the initial value
        - leaves a reload that fails as it is: back to the initial value
        - superseded by a newer one, neither writes what it read nor raises its failure
        - never keeps what was loaded for another subject
        - does not keep what was loaded before a watched source changed
- `packages/ui-vue-tenant/tests/component/a-withdrawn-feature-is-told-beside-the-plan.test.ts`
    - a withdrawn feature, beside the plan
        - says it could not read them where the route answers something else, and keeps the page

<!-- END proof -->

### SC-UI-021 — A campaign that worked looks like a success, not a fault

🟢 A fully redeemed promotional code is shown as spent, not in the colour reserved for errors.

_Source:_ release 1.0.0-rc.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/promo-code-tiles.test.ts`
    - promo code status tiles
        - count every row the tenant has
        - keep their counts when a tile narrows the table
        - keep their counts while the search narrows the table

<!-- END proof -->

### SC-UI-022 — A tenant downloads its subscription's invoices and tells them from the application's

🟢 💰 A tenant downloads the invoices of its own subscription
(`SC-PRIC-097`), served by the tenant routes SaaSiCat already mounts behind the application's tenant
guards and the billing permission (`SC-UI-023`), so an application wires nothing new for it beyond
mapping that permission to its roles. Each invoice names who issued it, and an application that
invoices its own customers labels the subscription's as the operator's.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue-tenant/tests/component/a-tenant-reads-its-invoices.test.ts`
    - the tenant's invoices
        - stand under their own heading, named by who issued them
        - name each its own issuer where more than one issued them
        - show number, issue date, period, due date and total, each day as the page writes days
        - say where each stands, a payment paid on the day the server names
        - write each amount in the currency of its invoice, as the app formats it
        - link a cancelled invoice to its cancellation and its replacement, and each of those back
        - lead from a link to an invoice on a page not read yet, reading it first
        - offer the document once it is archived, and say it follows until then
        - name one issued in a test operation a test, in words beside its number and in its
          download, and one issued live as before
        - say so where a document could not be downloaded, and keep the list
        - go on with the next page below the first, where there is one
        - keep the rows read where a further page could not be, and say so beneath them
        - that could not be read are said to be so
    - the contract confirmations beside them
        - name each contract and its days, and offer the archived ones for download
    - a contract confirmation made in a test operation
        - is named a test beside its line and in its download, and one made live or not yet as
          before

<!-- END proof -->

### SC-UI-023 — A tenant's invoices, payment method and billing details need the billing permission

🟢 🔒 They show the subscriber's amounts, address and masked payment
details, which not every user of a tenant is meant to see. The permission governs the whole billing
area, reading and changing alike: the invoices and their downloads, the account (`SC-PRIC-049`) and
the payment method (`SC-PRIC-030`). The plan, the usage and a change's preview stay open to every
signed-in user (`SC-ADM-026`). The application maps the permission to its own roles, and the tenant's
administrator holds it unless the application says otherwise. A user without it sees neither the
list nor a download, and a request built by hand is refused where it is served (`SC-SEC-004`).

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-tenant-changes-its-payment-method-through-the-gateway.test.js`
    - the billing permission
        - the tenant's administrator holds it unless the application says otherwise
        - the application's guards decide who holds it, instead of the role
        - the guards passed to the module are the ones the routes ask
        - every route of the payment method is behind authentication and the permission, reading
          included
    - SaaSiCatModule composes payments
        - the billing permission named once, under tenantBilling, guards the payment routes too
- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - every route of the billing details is behind authentication and the permission, reading
      included
    - the tenant reads whom it is billed to
        - its own subscriber, with the customer number, the legal identity and the contact details
        - the tenant comes from the session: another tenant's session reads its own subscriber
        - a tenant without a subscriber, and a request without a tenant, are refused
- `packages/nest/tests/a-tenant-reads-its-invoices.test.js`
    - every route of the invoices and confirmations is behind authentication and the permission,
      reading and paying included
- `packages/ui-vue/tests/a-payment-method-is-shown-to-whoever-may-see-it.test.js`
    - loading the payment method
        - a user holding the permission sees the one in use
        - a subscriber without one yet is shown the card, empty
        - a ${status} hides the card without an error: ${why}
        - any other failure keeps the card and says it failed
        - an answer in another shape is an error, not a subscriber without a payment method
        - the prefix the billing routes sit under is used as given
    - the day a direct debit entered now is collected on
        - is carried as the server says it
        - is none again once a later read fails
        - is none where the server does not say
    - changing the payment method
        - asks for the gateway form with both URLs, and answers where to go
        - a refusal reaches the caller with its code
- `packages/ui-vue/tests/a-tenant-reads-its-invoices.test.js`
    - the tenant's invoices
        - are read with the confirmations, and the part is shown
        - answered ${status}, are a part not for this user, not an error
        - that fail otherwise are an error the page reports
        - answered ${why} are an error, not a subscriber without invoices
        - go on a page at a time, after the last invoice read, until there is none
    - an invoice a link names
        - on a page not read yet, is read with the pages up to it, and no further
        - asked for twice at once, as by a double click, reads each page once
        - after a further page failed, is read on the next try
        - where a page keeps failing, stops after one try
        - read already, reads nothing more
        - on no page, is looked for to the last page, and said not to be there
    - a document downloaded
        - is the invoice’s archived file, handed over as it arrived
        - is the contract’s archived confirmation
        - refused, reaches the caller, saves nothing, and the download is over
- `packages/ui-vue/tests/billing-details-are-shown-to-whoever-may-see-them.test.js`
    - loading the billing details
        - a user holding the permission sees them
        - a ${status} hides them without an error: ${why}
        - any other failure keeps the part and says it failed
        - an answer in another shape is an error, not a subscriber nobody told anything
        - an answer ${label} is an error, not a card that offers every field
        - the prefix the billing routes sit under is used as given
    - changing the contact details
        - sends the change and shows the details as the server now has them
        - a refusal reaches the caller with its code and field, and the details shown stay
- `packages/ui-vue-tenant/tests/component/a-payment-method-is-changed-in-the-providers-form.test.ts`
    - who sees the card
        - a user holding the billing permission sees the payment method in use
        - a user without it sees nothing at all, not even the heading
        - nor does anyone where the installation takes no payment methods
        - a failure to load is said, and offers no change it could not show the result of
    - what the card says
        - a subscriber without a payment method is offered to add one
        - a direct debit names its account and the mandate it is collected under
        - in German too, and a card whose network the provider did not name
    - before it is replaced
        - says a new card is charged at once and a new direct debit no earlier than the day the
          server names, as the application writes days
        - writes the day as it came where the application gives no date formatter
        - says nothing of it where the server names no day
    - changing it
        - opens the provider's form and sends the person there, back to this page
        - a form that could not be opened is said on the card, and nobody is sent anywhere
- `packages/ui-vue-tenant/tests/component/a-tenant-finds-its-billing-under-billing.test.ts`
    - the billing section
        - a user holding the billing permission finds the payment method and the billing details
          together
        - ${why} is shown nothing at all
        - an installation that takes no payment methods still shows the billing details
        - the routes are read under the prefix the application gives, and the texts it overrides are
          used
    - the billing details
        - show the legal identity as it stands, with no field to change it, and say who changes it
        - offer the contact details as fields, each named by its label
        - the country is named by its label alone, and described by its hint
        - stop each field where the server would refuse it, so nothing too long is saved
        - save only once something changed, send only what changed, and say it was saved
        - the fields cannot be changed while a save is on its way, so no edit is lost to its answer
        - a field the server refuses is named by its label and marked, and nothing claims it was
          saved
        - any other failure says the details were not saved
        - a failure to load is said, with no form to fill
    - the details the application keeps elsewhere
        - are shown as text, followed by the sentence saying where they are changed, and only the
          rest is a field
        - a save sends only what the tenant changes here
        - the application's own sentence replaces the default one
        - the application's slot replaces the sentence, so it can link to its page
        - where the tenant changes none of them, every one is text and nothing offers to save
        - where the tenant changes every one, nothing is kept elsewhere and no sentence says so
        - an empty one is still named in what holds the next contract back, and shown as not stated
        - a change the server says is made elsewhere is refused in the reader's language
          (${locale}), by the field's label
        - an answer that does not say which details the tenant changes here is a failure to load
    - what holds the next contract back
        - the customer type is shown with the identity, as the operator keeps it
        - the empty address fields by their labels, then the adapter sentence
        - once the tenant fills the address in and nothing holds it back, the notice goes
        - where ${label}, there is no notice
    - the plan page
        - shows the payment method at its foot unless told otherwise
        - leaves it out, and does not ask for it, where the application keeps billing elsewhere
    - the account, at the top of the billing section
        - says what is open, of that what is overdue, and beside it the credit to be refunded
        - says only what is open where nothing is overdue, and no credit where none is owed
        - says so where nothing is open
        - writes each amount in its own currency, as the app formats it
        - calls a credit a Guthaben in German, never a Gutschrift
        - stands above the invoices
        - is not there for a user the server does not let see it
        - that could not be read says so

<!-- END proof -->

### SC-UI-025 — A tenant finds its billing in one section an application mounts where it keeps billing

🟢 A tenant looks for its payment method under billing, not at the foot of its plan page: "what did
I book" is a decision made rarely, "my card expires next month" is a chore that comes up without
one. The payment method and the billing details are one section, `TenantBillingSection`, which an
application mounts under whatever its navigation calls billing, and the plan page leaves the payment
method out when told to, so it is in one place. The invoices (`SC-UI-022`) and the account
(`SC-PRIC-049`) arrive in the same section, so an application that mounts it changes nothing when
they do. Every part is behind the billing permission (`SC-UI-023`).

_Source:_ #303

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - the billing details where no payment gateway is wired
        - are mounted once, with a gateway and without one
        - the tenant reads them and changes what the application lets it change
        - a name that is not a contact detail stops the start there too
- `packages/ui-vue-tenant/tests/component/a-tenant-finds-its-billing-under-billing.test.ts`
    - the billing section
        - a user holding the billing permission finds the payment method and the billing details
          together
        - ${why} is shown nothing at all
        - an installation that takes no payment methods still shows the billing details
        - the routes are read under the prefix the application gives, and the texts it overrides are
          used
    - the billing details
        - show the legal identity as it stands, with no field to change it, and say who changes it
        - offer the contact details as fields, each named by its label
        - the country is named by its label alone, and described by its hint
        - stop each field where the server would refuse it, so nothing too long is saved
        - save only once something changed, send only what changed, and say it was saved
        - the fields cannot be changed while a save is on its way, so no edit is lost to its answer
        - a field the server refuses is named by its label and marked, and nothing claims it was
          saved
        - any other failure says the details were not saved
        - a failure to load is said, with no form to fill
    - the details the application keeps elsewhere
        - are shown as text, followed by the sentence saying where they are changed, and only the
          rest is a field
        - a save sends only what the tenant changes here
        - the application's own sentence replaces the default one
        - the application's slot replaces the sentence, so it can link to its page
        - where the tenant changes none of them, every one is text and nothing offers to save
        - where the tenant changes every one, nothing is kept elsewhere and no sentence says so
        - an empty one is still named in what holds the next contract back, and shown as not stated
        - a change the server says is made elsewhere is refused in the reader's language
          (${locale}), by the field's label
        - an answer that does not say which details the tenant changes here is a failure to load
    - what holds the next contract back
        - the customer type is shown with the identity, as the operator keeps it
        - the empty address fields by their labels, then the adapter sentence
        - once the tenant fills the address in and nothing holds it back, the notice goes
        - where ${label}, there is no notice
    - the plan page
        - shows the payment method at its foot unless told otherwise
        - leaves it out, and does not ask for it, where the application keeps billing elsewhere
    - the account, at the top of the billing section
        - says what is open, of that what is overdue, and beside it the credit to be refunded
        - says only what is open where nothing is overdue, and no credit where none is owed
        - says so where nothing is open
        - writes each amount in its own currency, as the app formats it
        - calls a credit a Guthaben in German, never a Gutschrift
        - stands above the invoices
        - is not there for a user the server does not let see it
        - that could not be read says so

<!-- END proof -->

### SC-UI-024 — A tenant's invoice list says what each invoice stands for

🟢 💰 Each entry shows its number, issue date, period, total and due
date (`SC-PRIC-046`), and whether it is open, collected on a given day, reversed, or cancelled and
replaced; a cancelled invoice links to its cancellation and its replacement, and each of those links
back. A credit shows that it is to be refunded, and the contract confirmations stand beside the
invoices (`SC-AUD-016`). The documents carry the names their tax adapter gives them (`SC-PRIC-027`),
and a credit on the account is never called by the name German VAT law reserves for an invoice the
recipient writes: Guthaben, not Gutschrift.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/what-follows-a-join-for-what-was-written-off.test.js`
    - an invoice a join kept written off
        - reaches the tenant as one with nothing to pay, and no answer to it names the amount, the
          day or why
- `packages/ui-vue-tenant/tests/component/a-tenant-reads-its-invoices.test.ts`
    - the tenant's invoices
        - stand under their own heading, named by who issued them
        - name each its own issuer where more than one issued them
        - show number, issue date, period, due date and total, each day as the page writes days
        - say where each stands, a payment paid on the day the server names
        - write each amount in the currency of its invoice, as the app formats it
        - link a cancelled invoice to its cancellation and its replacement, and each of those back
        - lead from a link to an invoice on a page not read yet, reading it first
        - offer the document once it is archived, and say it follows until then
        - name one issued in a test operation a test, in words beside its number and in its
          download, and one issued live as before
        - say so where a document could not be downloaded, and keep the list
        - go on with the next page below the first, where there is one
        - keep the rows read where a further page could not be, and say so beneath them
        - that could not be read are said to be so
    - the contract confirmations beside them
        - name each contract and its days, and offer the archived ones for download
    - a contract confirmation made in a test operation
        - is named a test beside its line and in its download, and one made live or not yet as
          before

<!-- END proof -->

### SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server

🟢 A moment a tenant's page shows as a day — when a booking started,
the last day of a minimum term, when a change takes effect — is the day it falls on in the
installation's zone (`config/saas.yaml#timeZone`, UTC where the file names none), as the
administration's days are (`SC-ADM-048`). Every answer that carries such a moment also carries its
days, the last day of what it ends and the first of what it begins, so a page of the platform's and
a screen an application builds from the same answer write the same day, whatever zone the browser
is in. The application decides how a day is written; the platform decides which day it is.

_Source:_ #336

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-moment-is-handed-out-with-its-days.test.js`
    - the days around a moment
        - ${what}: ${until} until, ${from} from
        - are refused for a zone the runtime does not know
    - the name the days stand under
        - ${moment} gains ${days}
    - a value handed out with the days of its moments
        - keeps every field and adds the days of each moment it names, a date or its text
        - names no days beside a moment that is absent
        - adds nothing it was not asked for
        - refuses a field that is not a moment, rather than name a day for it
    - the installation’s zone
        - is the one the settings name
        - is UTC for ${what}
- `packages/core/tests/a-refusal-names-its-days.test.js`
    - the days a refusal names
        - are written by the page, each one it names
        - and nothing it does not name, though it looks like a day
        - leave a named value that is not text as it is
        - are none where the refusal says ${what}
        - leave the refusal they were read from as it was
    - a refusal an adapter raises, as the platform answers it
        - names its day in the installation’s zone, says it is a day, and says it in English too
        - while the adapter itself names the UTC day, knowing no zone
        - is answered as it came where another, older copy of core built it without moments
        - is answered as it came where it names no day
- `packages/nest/tests/a-booking-fits-every-plan-ahead.test.js`
    - the day a refusal about a plan ahead names
        - is the day the plan ahead takes effect in the installation’s zone, named as a day
        - and the same in the preview of the booking
        - in UTC where the settings name none
- `packages/nest/tests/a-newer-add-on-version-is-offered.test.js`
    - an offer beside a booking
        - names the days around when it takes effect, in the installation’s zone
- `packages/nest/tests/a-newer-add-on-version-is-taken.test.js`
    - the switch goes ahead only while the version shown is still the offer
        - the offer it carries names the days of when it takes effect
- `packages/nest/tests/a-newer-version-is-offered.test.js`
    - an offer
        - names the days around when it takes effect, in the installation’s zone
- `packages/nest/tests/a-plan-change-cannot-strand-a-bundle.test.js`
    - the days a plan change blocked by an add-on names
        - are the last day the add-on runs and the first without it, in the installation’s zone
        - in UTC where the settings name none
        - the day a booking continues on another version is read in that zone too
- `packages/nest/tests/a-request-that-loses-a-race-reads-what-the-check-says.test.js`
    - a tenant whose subscription moves while the request is decided
        - and names the day it asked about as the installation’s day, said to be a day
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - the free switch before the date
        - names the add-on’s last day and the first without it in the installation’s zone
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - the days a tenant is shown of a withdrawal
        - are read in the zone the settings name, from when it is missing and from when it returns
        - in UTC where the settings name none
        - name the days of when a scheduled change brings a line, in that zone
        - a refusal for a cancellation on record names the day it lands and the last day it runs
        - and says it runs until that day, where the cancellation lands in the middle of one
        - of an end at once are the days around the moment it ends, previewed and done
- `packages/nest/tests/a-tenant-is-handed-the-days-of-its-add-ons.test.js`
    - the days of an add-on booking
        - are read in the zone the settings name
        - in UTC where the settings name none
        - are named for every moment of a booking, beside the moment itself
        - come with a booking added, cancelled or reinstated
    - the days of what a tenant is about to agree to
        - a booking’s preview names the days of its first period, its term and its end
        - a cancellation’s preview names the days of when it takes effect
        - a newer version taken names the days of when it takes effect
    - who may make an add-on change, as its preview says
        - the administrator may book and cancel what the previews show
        - a member reads both previews, and is told the administration makes the change
- `packages/nest/tests/a-tenant-is-handed-the-days-of-its-plan.test.js`
    - the days of the subscription
        - are read in the zone the settings name, for every moment it is shown
        - in UTC where the settings name none
        - name none beside a moment that is absent
        - a pilot ends on the day that was picked, whatever the zone
        - the end of a cancellation declared before the effective date was stored is that date
    - the days of what the account says is ahead
        - what cancelling now would do names the days of its date, its term and its deadline
        - and no deadline where no notice is owed
        - a retirement on its way names the days of when it takes effect, and keeps its last day
        - a package snapshot names the days of when it was captured
        - one that carries no moment it was captured at names none, and the read goes on
    - the days of a change and of a cancellation
        - a plan change’s preview names the days of when it would take effect
        - what is still charged for the time before a change names the days it covers
        - a scheduled change names the days of when it lands
        - a cancellation declared names the days of when it was declared and when it lands
        - and a repeat names the days of the date it already had
    - who may make a change, as its preview says
        - the administrator may, and is told so
        - another user of the tenant sees the preview, and is told the administration makes it
    - who may make a change, as the subscription says
        - the administrator may
        - another user of the tenant reads the subscription, and may not
- `packages/nest/tests/a-version-offer-is-taken.test.js`
    - the switch goes ahead only while the version shown is still the offer
        - the offer it carries names the days of when it takes effect
- `packages/nest/tests/an-add-on-booking-switches-before-its-date.test.js`
    - a plan that changes before the date
        - names the date as the installation’s day, and says it is a day
- `packages/nest/tests/an-add-on-is-on-sale-by-its-dates.test.js`
    - a tenant booking an add-on
        - says the day it goes on sale is a day, for the page to write as it writes days
- `packages/nest/tests/an-operator-retires-an-add-on-version.test.js`
    - reinstating a booking of a version being retired
        - names the first whole day without the booking in the installation’s zone, as a day
        - asks what can be booked instead on the day it would name, in the installation’s zone
- `packages/nest/tests/an-operator-withdraws-a-feature.test.js`
    - the preview of a withdrawal
        - names the day an earlier withdrawal is lifted from as the installation’s day
    - lifting a withdrawal
        - names the day it was lifted from as the installation’s day, and says it is a day
    - the public feature registry
        - names the days of each mark in the zone the settings name
- `packages/nest/tests/no-plan-on-sale-names-the-installations-day.test.js`
    - a plan with no version on sale
        - is refused naming the installation’s day, as a day
        - in UTC where the settings name none
- `packages/nest/tests/the-last-day-to-cancel-counts-in-full.test.js`
    - the days are the installation’s
        - a window billed in UTC is told its last day in Berlin, and stepped in its own calendar
        - an installation that names no zone counts in UTC
        - a page is named the last day in the zone the file names, UTC where it names none
    - the day a page names is the day the decision applies
        - ${what}, ${days} days of notice
- `packages/ui-vue-tenant/tests/component/a-day-is-written-as-that-day-in-every-zone.test.ts`
    - a day handed to the application’s formatter
        - is that day for a viewer in ${zone}
        - is written by the application’s formatter, and a dash stands for none
- `packages/ui-vue-tenant/tests/component/a-later-change-is-acknowledged.test.ts`
    - the day a change takes effect, from either side of it
        - what falls away does so from the first day, and what stays runs until the last
        - the preview names the first day the change applies
        - the confirmation names the first day the change applies, and the price is due from it
        - a trial pays regularly from its end, named by the last day the trial covers
        - and from the trial the change projects, where it projects one
- `packages/ui-vue-tenant/tests/component/a-plan-day-is-the-one-the-server-names.test.ts`
    - the plan card
        - is billed again from the first day of the next period
        - ends a trial on the last day it covers
        - ends a pilot on the day that was picked
        - names the first day a scheduled change applies
        - and the first day a newer version taken for the end of the term applies
        - runs a cancelled subscription until the last day it covers
        - says an ended subscription has ended since the first day it no longer ran
    - the confirmation of a cancellation
        - names the last day the subscription runs, and the last day notice could be given
    - the retirement of the version the tenant is on
        - says the subscription moves on from the first day of the replacement
        - a switch that costs no more applies its price from the day the next period starts
    - the package the subscription was concluded from
        - was captured on the day the server names
- `packages/ui-vue-tenant/tests/component/a-refusal-day-is-the-one-the-server-names.test.ts`
    - a refusal that names a day
        - writes it as the application writes days
        - names the last day it runs and the first day without it, in English as well
        - sets the name of an add-on into the sentence as it was given, its quotation marks too
        - writes only the values it names as days
        - from a server that names none, leaves the values as they came
        - a blocker of a preview writes its days the same way
        - ending at once, refused for a cancellation on record, names the last day it runs
- `packages/ui-vue-tenant/tests/component/a-withdrawal-day-is-the-one-the-server-names.test.ts`
    - a withdrawal told beside the plan
        - has been missing since the first day it took the feature away
        - is missing from the first day it takes the feature away, and back from the first day it
          returns
        - reduces a line a scheduled change brings from the first day of the change
        - ending at once ends on the day the end falls on
        - from a server that names no days yet, writes a dash rather than a day of its own
    - the mark beside a withdrawn feature
        - is missing from the first day it takes the feature away, and back from the first day it
          returns
- `packages/ui-vue-tenant/tests/component/an-add-on-day-is-the-one-the-server-names.test.ts`
    - a booking in the add-on store
        - runs its minimum term until the last day the server named
        - a cancelled one runs until the last day of its cancellation
        - a switch taken for the end of its term is said from the first day it applies
    - beside a booking in the add-on store
        - a retirement says from the first day the server named that the booking moves on
        - a newer version that takes something away takes effect from the first day named
    - the preview of a booking and of its cancellation
        - names the last day of ${what}
        - names the last day before a cancellation takes effect
    - a booking on the page of the tenant’s add-ons
        - is booked since the first day the server named
        - runs its minimum term until the last day the server named
        - a cancelled one was cancelled on its day, and runs until the last day of it
    - an answer from a server that names no days yet
        - a switch it took is said as taken, with a dash for the day it does not name
- `packages/ui-vue-tenant/tests/component/an-upgrade-says-what-it-is-charged-for.test.ts`
    - what the add-on lines read, from the amounts the server named
        - the last day reaches the application’s formatter as the day the server named
    - the day an add-on ends on, as the lines write it
        - reaches the application’s formatter as the day the server named, and is what the eye lands
          on
- `packages/ui-vue-tenant/tests/component/the-configurator-sells-what-is-priced.test.ts`
    - a withdrawn feature beside an add-on
        - is marked with the first day the server names, written as the configurator writes days
- `tests/the-server-names-each-day-by-its-kind.test.js`
    - the server
        - names every day by its kind rather than cutting it out of a timestamp
    - the rule, on sources written to break it
        - refuses each way of cutting a day out of text
        - leaves the named days, other slices and the prose about them alone
- `tests/the-tenant-package-writes-the-days-the-server-names.test.js`
    - the tenant package
        - hands the application’s formatter only the days the server named
    - the rules, on components written to break them
        - a call in the template is read as one in the script
        - an arrow may pass its parameter on, and nothing else
        - only the one place calls the formatter itself
        - a date is written with toLocaleDateString only inside a formatDate

<!-- END proof -->

### SC-UI-029 — Every list of invoices and contract confirmations names a test document as one

🟢 💰 An invoice issued, or a contract confirmation made, in a test operation (`SC-AUD-024`) is
marked "Test" beside it on every list a tenant or an operator reads it in — the tenant's invoices
and confirmations; the operator's register, the open items, and a subscriber's record with its
invoices, its contracts and the invoices of each contract — and its download is named a test
document's: in words, never by a colour alone. One issued live shows nothing extra. The register's
export for a tax advisor (`SC-ADM-043`) names each invoice's operation, `test` or `live`, in a
column of its own. Where it stops: a confirmation not rendered yet carries no mark, because its
operation is recorded when it is first rendered; and a reconciliation case or a credit names the
invoice it concerns by its number alone.

_Source:_ #523

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-contract-reads-as-it-was-frozen.test.js`
    - a contract as the list shows it
        - names the operation its confirmation was made in once it is, and none before
    - the invoices issued under a contract
        - name one issued in a test operation as one, and one issued live as live
- `packages/core/tests/an-export-is-what-was-recorded-by-its-moment.test.js`
    - the schema an export is published under
        - names the operations an installation issues its invoices in, no more
    - an export as of a moment
        - names the operation each invoice was issued in, a test one as a test
    - the files an export is written to
        - write the operation of each invoice in a column of its own, a test one as test
- `packages/nest/tests/a-tenant-reads-its-invoices.test.js`
    - a tenant's invoices
        - name one issued in a test operation as one, and one issued live as live
    - a tenant's contract confirmations
        - name one made in a test operation as one, one made live as live, and one not made yet
          neither
- `packages/nest/tests/an-operator-reads-the-invoice-register.test.js`
    - a page of the register
        - names an invoice issued in a test operation as one, and one issued live as live
- `packages/nest/tests/an-operator-reads-the-open-items.test.js`
    - the open invoices
        - name one issued in a test operation as one, and one issued live as live
- `packages/nest/tests/an-operator-reconciles-what-matched-nothing.test.js`
    - where each of a subscriber's invoices stands
        - names one issued in a test operation as one, and one issued live as live
- `packages/ui-vue/tests/an-invoice-says-where-its-payment-stands.test.js`
    - the download of an invoice
        - is named a test invoice’s for one issued in a test operation, in both languages
        - is named as before for one issued live
- `packages/ui-vue/tests/component/an-operator-reads-the-invoice-register.test.ts`
    - the register of invoices
        - names an invoice issued in a test operation a test, in words beside its number and in its
          download, and one issued live as before
- `packages/ui-vue/tests/component/an-operator-reads-the-open-items.test.ts`
    - the open items
        - name an invoice issued in a test operation a test beside its number, and one issued live
          as before
- `packages/ui-vue/tests/component/an-operator-reads-where-each-invoice-stands.test.ts`
    - an invoice in a subscriber’s record issued in a test operation
        - is named a test beside its number and in its download, and one issued live as before
- `packages/ui-vue/tests/component/subscriber-record-shows-the-contracts.test.ts`
    - the subscriber's record shows its contracts
        - a confirmation and an invoice made in a test operation are named a test, and live ones as
          before
- `packages/ui-vue-tenant/tests/component/a-tenant-reads-its-invoices.test.ts`
    - the tenant's invoices
        - name one issued in a test operation a test, in words beside its number and in its
          download, and one issued live as before
    - a contract confirmation made in a test operation
        - is named a test beside its line and in its download, and one made live or not yet as
          before

<!-- END proof -->

### SC-UI-026 — A tenant locked out for maintenance sees one page that says so, and carries on afterwards

🟢 Instead of each action failing on its own, the application shows a maintenance page with the
expected end — or that it is taking longer than announced — and the operator's message. It notices by
itself when the lock is lifted and returns the tenant to the screen they were on, still signed in and
loaded afresh; input not yet sent when the lock began is not kept, which the announcement ahead of
the window gives notice of. A request the lock refused on its way is not dropped silently: the page
says that what the tenant was doing was not carried out.

_Source:_ #329

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/use-maintenance-status.test.js`
    - recognising the lock’s refusal
        - a 503 with the code MAINTENANCE is one, with the window it carries
        - a refusal that carries no window still means the lock holds
        - another status, another code or a page that is not JSON is not
        - a report reaches every listener until it stops listening
    - the status a tenant’s page reads
        - asks the status route under the given base, once at first
        - asks again every minute, and every quarter of a minute while locked
        - what cannot be asked leaves what was known standing
        - a reported refusal locks at once and is remembered until the lock is lifted
        - a poll that started before a reported refusal does not put the page back
        - stops asking, and stops listening, when the page goes
- `packages/ui-vue-tenant/tests/component/a-locked-out-tenant-sees-one-page.test.ts`
    - the maintenance gate
        - with nothing announced, the application and nothing else
        - an installation that keeps no windows answers 404, and the application runs
        - a window ahead is announced above the application, with the operator’s message
        - while the lock holds, one page with the expected end — and no application behind it
        - past its announced end, it says it is taking longer
        - once the lock is lifted, the tenant is back on the screen it was on
        - a refused request switches to the page at once and says it was not carried out
        - a 503 that is not the lock’s — a proxy’s, say — is not taken for maintenance

<!-- END proof -->

### SC-UI-027 — The administration's framework stylesheet is the one of the framework it runs

🟢 The stylesheet the integrator imports from the administration is the one of the Quasar release
its components run on, whatever release the integrator's installer picks. A copy taken when the
package was built would stay at that release while the framework's code moved on to a newer one —
and a newer release changes its markup and its stylesheet together. The import the integrator
writes is the same as before.

_Source:_ ADR 0014 · #425

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/e2e/consumer-quasar-stylesheet.spec.ts`
    - carries Quasar's own rule for a button
- `packages/ui-vue/tests/quasar-stylesheet-is-the-installed-quasars.test.js`
    - the Quasar stylesheet the administration hands out
        - is what the package exports as ./quasar.css
        - imports Quasar's stylesheet and holds nothing of its own
        - names a stylesheet Quasar publishes beside its JavaScript

<!-- END proof -->

### SC-UI-030 — What a page shows of the tenant follows a change made on it

🟢 A subscription taken out again, cancelled or ended at once, a plan or a version changed, an add-on
booked, cancelled, taken back or moved to another version, and a payment started, change what the
rest of the page shows as well: the plan and its add-ons, whether and why the tenant is held back,
its account, its invoices, and what it may use. Each part that had been read is read again by
itself, without a reload of the page, also where the change was scheduled for later; what it showed
stays until the new answer is there, and stays where reading again fails. Nothing a person is typing
is overwritten.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/a-page-follows-what-moved-the-tenant.test.js`
    - what a change of the subscription made on the page moves
        - each.name › is read again, and shows the old answer until the new one is there
        - each.name › keeps what it showed where reading again fails
        - each.name › is not read for a page that has not read it
        - each.name › is not read for a page that is gone
        - each.name › shows the later answer where the earlier one arrives after it
        - each.name › stays with the later answer where the earlier read ${failed} after it
    - what stays as it was
        - the catalogue and the payment method, which no such change moves
        - a composable created outside any scope, which nothing would ever stop — unless the
          application holds it
        - the add-ons that were read, where the plan can be read again and they cannot
        - an entitlement asked for by the application itself and refused is cleared, as a lock-out
          has to be
    - what tells the page
        - ${each.name} tells everybody else once, and reads its own once
        - ${each.name} refused tells them too, since the state usually moved
        - ${name}: every change ${answered} tells them once, and nothing it only asks
        - a change gone through keeps the plan and its add-ons where ${failing} be read again, and
          says so
        - add-ons read later stand where an earlier read of them fails after it
        - a change on a page without add-ons says nothing of them
        - ${name}: the plan, its add-ons and what the tenant may use are read once
        - a preview tells nobody
        - an application that stopped hearing it hears nothing
    - a list of invoices the reader paged through
        - keeps its length, gains the new invoice at its head, and shows the new confirmation
        - adds no page twice where the change comes while one is being read
        - leaves out no invoice where the next page is asked for while it is read again
        - adds a page only to the list it was asked for
        - says nothing of a page of the old list that failed, and keeps reading
        - is read once where it was asked for anew after the change
        - waits with a further page for the list asked for anew
- `packages/ui-vue-tenant/tests/component/a-booking-names-the-add-ons-it-ends.test.ts`
    - a booking confirmed
        - reads the plan and its add-ons again, each once
- `packages/ui-vue-tenant/tests/component/a-page-that-cannot-be-read-again.test.ts`
    - a page whose tenant moved and that cannot be read again
        - ${name} keeps what it showed and says it may be out of date
        - ${name} says so too where its add-ons alone cannot be read again
        - ${name} says that it failed where there is nothing to show
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - a return taken out on a page that shows more of the tenant
        - in the banner: the plan section shows the new subscription, read once
        - in the plan section: the banner goes, and the section reads its subscription once
        - where the subscription cannot be read again: what was read stays, with a line that says so
- `packages/ui-vue-tenant/tests/component/undoing-a-cancellation-names-the-add-ons-it-ends.test.ts`
    - a cancellation of an add-on undone
        - reads the plan and its add-ons again, each once

<!-- END proof -->

### SC-UI-031 — What a tenant agrees to is in view beside the button that agrees to it

🟢 A tenant that subscribes again, books an add-on, changes its plan or cancels reads the price, the
dates and the notice it agrees to directly before the button, and whenever that button is in view
they are in view with it, on a desktop window and on a small phone, in the light and the dark theme.
In a window with room for both, what the tenant chooses from scrolls and the terms and the button do
not. In a narrow or a low one the dialog scrolls as one text that begins at its heading and ends in
the terms and the button, so whoever reaches the button came past everything above it, a warning
that a feature would be paid for twice as well.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/e2e/confirmation-terms.spec.ts`
    - ${each.name}: the button is in view only together with its terms
- `packages/ui-vue-tenant/tests/component/a-booking-states-what-it-commits-to.test.ts`
    - what is confirmed stands directly above the confirmation, outside what scrolls
        - the price, the first period and the term of a booking
        - the day a cancellation lands and what it saves
        - while what is asked is loading, no terms — and the region is there to announce them
- `packages/ui-vue-tenant/tests/component/a-tenant-comes-back.test.ts`
    - before confirming, the tenant reads what it comes back on
        - directly above the confirmation, outside what scrolls, and announced

<!-- END proof -->

### SC-UI-032 — Every price the operator keeps reads as net

🟢 💰 A price the operator enters in the administration is a net price, and the field that takes it
says so in every language the interface ships: a plan version's prices, an add-on's monthly and
yearly price, and a promotion's fixed amount and intro price. Each of them meets the catalogue's net
price, and tax is added on the invoice (`SC-PRIC-056`), so a field that named no basis would let an
operator enter a gross amount and have tax added on top of it.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/the-operator-reads-every-price-it-keeps-as-net.test.js`
    - the operator reads every price it keeps as net
        - every shipped language has its word for net
        - ${locale}: ${field} says it is net

<!-- END proof -->

### SC-UI-033 — Every amount a refusal names is written in its currency, as the page writes money

🟢 💰 A refusal that names an amount — what an invoice still owes, what a credit still holds, what a
line of a contract adds up to — carries the currency beside it and says which of its values are
amounts, so the page that shows the refusal writes each of them as it writes every other amount, in
that currency and in the reader's language, and a screen an application builds from the same answer
can do the same. A count or a limit is a number too and is left as it came. The server's own
sentence, which a log or a command line reads, names each amount to the cent with its currency
after it.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-refusal-names-its-amounts.test.js`
    - the amounts a refusal names
        - are written by the page in the currency the refusal names, each one it names
        - and nothing it does not name, though it is a number
        - leave a named value that is ${what} as it is
        - are none where the refusal names no currency
        - are none where the refusal says ${what}
        - leave the refusal they were read from as it was
    - an amount as the server’s own sentence names it
        - ${amount} is ${text}
        - names the currency it is given
- `packages/nest/tests/a-contracts-lines-add-up-to-its-totals.test.js`
    - a contract mixing rhythms
        - names what the lines add up to and what the contract states as amounts of its currency
    - nothing a contract takes off is negative
        - a discount that adds money is named as an amount of the contract’s currency
- `packages/nest/tests/an-invoice-is-cancelled.test.js`
    - a cancellation that says what was not owed
        - names what a line stands at and what was said of it as amounts of the invoice’s currency
        - names what was said as it was said where it is no amount
        - names what the replacement would ask for as an amount of the invoice’s currency
- `packages/nest/tests/an-invoice-written-off-is-not-cancelled.test.js`
    - an invoice of which something stands written off
        - names the amount written off to the cent, with its currency, in the server’s sentence
- `packages/nest/tests/an-operator-reads-and-pays-out-a-credit.test.js`
    - a payout the operator records
        - beyond what the credit still owes names what is open as an amount of its currency
- `packages/nest/tests/an-operator-withdraws-a-feature.test.js`
    - announcing a withdrawal
        - names the lowest price a reduction exceeds as an amount of the installation’s currency
- `packages/ui-vue/tests/admin-error.test.js`
    - a refusal that names an amount
        - writes the amount as the interface writes money, in the currency the refusal names
        - with the days and the name beside it, as either language writes them
        - in the currency the refusal names, not the interface’s
        - and only the values it names as amounts
        - and leaves an amount as it came where the refusal names no currency
- `packages/ui-vue-tenant/tests/component/a-refusal-amount-is-written-as-the-page-writes-money.test.ts`
    - a refusal that names an amount
        - writes it as the application writes money, in the currency the refusal names
        - hands the application the currency the refusal names
        - and only the values it names as amounts
        - a hook that failed with such a refusal says it the same way

<!-- END proof -->

### SC-UI-034 — The administration's menu is one surface from top to bottom, however long it is

🟢 A menu longer than the window scrolls as a whole, and its surface reaches behind the last entry
and a footer under it; a shorter one fills the window to its lower edge, with the footer there. That
holds in the light and the dark theme, beside the page in a wide window and over it on a phone. An
operator who scrolls to the end would otherwise read the menu's light text on a white ground, and
the last entries are the ones that run the installation. Where it stops: what an application puts
into the footer brings its own colours.

_Source:_ #339 (decided 2026-12-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/e2e/consumer-shell-drawer.spec.ts`
    - longer than the window, scrolled to its end — ${colorScheme}, ${size}
    - shorter than the window — ${colorScheme}, ${size}

<!-- END proof -->

### SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown

🟢 An operator looks for a page by its subject: the tenants and their contracts, what is billed and
paid, what is sold, what runs the installation. Each subject is a section of the menu, and the
section of the page shown stands open, on a record below a list as on the list itself. Opening
another closes it and leads to no page; that one then stays open, while the language changes and
while entries are added to it or taken from it, until the operator goes to another page. A closed
section that holds the page shown says so, and no other does.

What is in the menu is what the operator is offered (`SC-ADM-015`): a section with one page stands
there as that page, set apart from the entries of an open section, and one with none is not there.
An application's own pages join a section of the platform or form one of their own, which opens and
closes alike. The application may order the sections, and one its order leaves out stands at the end
rather than disappearing; within a section the pages keep the order the manifest lists them in.

Where it stops: a page the menu does not name opens no section, and an entry without a section
stands in the menu by itself.

_Source:_ #339 (decided 2026-12-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-menu-order-comes-from-the-platform.test.js`
    - the order of the platform’s pages
        - is the menu’s, section by section
        - holds subscriptions and promo codes switched off until somebody serves them
- `packages/ui-vue/tests/component/the-menu-opens-one-section-at-a-time.test.ts`
    - the menu of the administration
        - opens at the section of the page, and at no other
        - opens another section on a click, closes the first and goes nowhere
        - closes the open section on a click, which still says that the page is in it
        - opens the section of a page the reader goes to, whatever they had opened
        - keeps the section the reader opened while the page only changes its query
        - counts a record below a list to its entry
        - opens nothing for a page it does not name
        - heads its sections with buttons that say what they open
    - what stands in the menu without a head
        - a section with a single entry is that entry
        - a section whose pages the operator may not see is not there
        - entries whose section has no name
        - everything before the manifest is there, and nothing where nothing is given
    - entries the application adds beside the manifest
        - stand at the end as they are, without a section or with a blank one
        - fold like any other under a section of their own
        - join a section of the platform by its word, in every language
        - stand after the pages of the manifest in a section both fill
        - stand in a section only they fill where the platform’s order puts it
        - stand in a section only they fill where the application’s order puts it
        - stand after the fallback before the manifest is there, whatever their section
    - an entry whose address holds more than a path
        - is marked once it is clicked, and its section stays open
        - is found by a path the browser has escaped
        - is the first of its path where none is the address shown
        - has the pages below it
    - the menu in another language
        - keeps the section open that the reader opened, a platform one or an own one
    - the order of the sections
        - is the platform’s in every language
        - is the application’s where it gives one, with the pages it puts elsewhere
- `packages/ui-vue/tests/e2e/consumer-shell-drawer.spec.ts`
    - are told from an entry of no section by where their own entries stand
    - keep the mark of the page to one head where the system picks the colours
    - on a phone, a click on one leaves the menu open, and one on an entry closes it
- `packages/ui-vue/tests/nav-place.test.js`
    - the menu entry a path belongs to
        - ${what}: ${path}
        - of two entries that cover a path, the longer address wins, in either order
        - an exact entry covers its own address only
        - no section, and a section without entries, hold nothing
        - a page the application moved is found where it moved to
        - where an address holds more than a path › ${what}: ${address}
        - where one entry is the page and others are views of it › ${what}: ${address}
        - a view of one record that is not shown leaves the record to its list
        - the root is an entry of its own and covers no page below it
- `packages/ui-vue/tests/the-menu-orders-its-pages.test.js`
    - the menu of the platform’s own pages
        - names every page the platform has
        - in English
        - in German
        - in a language translated in part, the rest is English and nothing is blank
        - billing is there only where something is in it
        - a backend that lists the pages in another order changes the order in a section only
    - the order the application gives the sections
        - by word, by name and mixed, in every language
        - that does not know billing leaves it at the end, and loses nothing
        - that names a section twice shows it once
        - the platform’s own is the same by its names and by its words
- `packages/ui-vue/tests/use-open-nav-section.test.js`
    - the open section of the menu
        - is the page’s, on its records too, and none on a page the menu does not name
        - follows the manifest that arrives after the page
        - is the one the reader opened, and none once they close it
        - is the page’s again on every other page, and an earlier choice does not return
        - stays the same one while its name changes with the language
        - gives way to the page’s when the reader may no longer see it
        - stays open while an entry is added to it or taken from it
        - is found again where one language splits it and another does not
        - is the first of two that hold equally many of its entries
        - stays open when an entry goes and the one left is in another section too
        - is the one with the very same entries before one that holds them and more
        - is told from another that begins with the same page
        - stays the reader’s while only the query, the hash or the spelling changes
        - is the one whose entry has the query shown, of two with the same path

<!-- END proof -->

### SC-UI-036 — Publishing an add-on puts on sale what the form says

🟢 💰 An operator who types a price and presses publish means that price. What stands unsaved in the
form of the draft is stored first and then published: prices, days, features, quotas, plans, the
public offer and the change note. The dialog names the prices and days that take effect, the plans
it can be booked with, and what the version gives or changes, from a draft read again from the
server where nothing was unsaved; where the store fails, nothing is published. An entry that cannot
be published — an amount that cannot be read, a missing first day, an end that is not after it, a
missing change note — is said at its field, before the dialog opens. Where it stops: what somebody
else saves in the draft while the dialog is open is published without having been shown there.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/publishing-an-add-on-takes-what-is-typed.test.ts`
    - publishing puts on sale what the form says
        - the change note, typed and not saved
        - the dialog shows the price just typed, not the one stored before
        - with nothing typed, nothing is saved first
        - while the draft before it is still being saved › what is typed on stays a change, and the
          dialog shows what was stored
        - while the draft before it is still being saved › another version chosen: no dialog about
          the one that was left
        - the publish sends no dates: the server takes those of the draft
    - what keeps the dialog shut
        - a refused save: the reason stands at the editor, and nothing is published
        - nothing typed, but the draft cannot be read again: it says so
        - published by somebody else meanwhile: it says so, and shows the version locked
        - published for a later day meanwhile, with a price typed: it says both
        - discarded by somebody else meanwhile: the page says so, naming it
        - a last day right after the first is accepted
        - two fields wrong: both say so, the first has the focus
        - nothing complains before publishing is asked for
    - the dialog shows the draft the server holds
        - changed by somebody else since the page read it
        - saved, not read again, and the form set back: the saved price is the one shown
    - the dialog is the last check, not a second form
        - it asks for nothing the form already has
        - a first version: its days, prices and offer, and nothing to compare
        - a version that ends, and one offered to nobody publicly
        - a price not set is said, not shown as zero
        - a plan with a price of its own for the add-on is named with it
        - a plan whose own price says there is none has none
        - a price of its own that names no plan applies to none, and is not shown
        - a first version: its features and quotas, with names and amounts
        - a quota without a limit is said, not shown as minus one
        - %s that gives nothing says so
        - which plans it goes with: $says
        - other plans than its predecessor: both are said
        - from chosen plans to every one
        - the same plans in another order are no change
        - a predecessor without an end stops the day before
        - a predecessor with an end keeps it
        - the changes are in the operator’s words
        - the same content twice: it says so

<!-- END proof -->

### SC-UI-037 — A field of the pricing page is stored when it is left, not while it is typed into

🟢 The pricing page has no button that saves: leaving a field, or ENTER in a field of one line, is
what says the text is finished. So nobody reads half a word on the public page, and a field left as
it was found stores nothing. What is typed stays with the plan version and the language it was typed
for, whatever the operator opens next, and a refusal leaves the text in its field with the reason
beside it; the top features are one list and have theirs below it. Once that field is out of sight,
behind another plan, language or tab or with the page left, the refusal is said once in a
notification that names the plan. Where it stops: with the page left, the text that was refused is
gone.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/a-pricing-field-is-saved-when-it-is-left.test.ts`
    - typing into a field
        - %s: keeps the focus to the end, and is one save
        - the plan’s name in another language
    - when a field is saved
        - ENTER saves, and leaving it afterwards does not save again
        - ENTER and leaving at once are one save
        - ENTER in the teaser is a new line
        - nothing changed, nothing sent
        - an emptied button text goes back to the automatic one
        - an emptied teaser goes back to the plan’s own description
    - a draft that is still open when the page moves on
        - another plan: stored for the one it was typed for
        - another version: stored for the one it was typed for
        - another language: stored for the one it was typed for
        - another tab, and the page itself
    - a save that is refused
        - leaves the entry in its field, with the reason beside it
        - is tried again with ENTER, and the reason goes once it is stored
        - after the page moved on is said where the operator is, and the entry waits
    - what was not stored is said once its field is out of sight
        - a badge refused while the language is switched
        - days that are none, then %s
        - is not said again before it is typed into again
        - corrected before going on: nothing is said
    - the top features
        - refused › stay in their fields with the reason beside them, whatever is switched next
        - refused › are tried again when a field is left again, and the reason goes
        - refused › and set back to what is stored: nothing is sent, and the reason goes
        - refused › while the page is left: said, naming the plan
        - refused › while another plan is opened: said once, and they wait there

<!-- END proof -->

### SC-UI-038 — A price of an add-on is typed and read in the language of the interface

🟢 💰 A German operator types 12.345,67 and an English one 12,345.67, and both store the same amount.
Nine ninety is understood in either spelling, because one or two digits after a comma or a point
cannot be a group of thousands. An amount with more than two decimal places or with misplaced groups
is refused at its field rather than rounded or guessed.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/a-typed-price-is-read-in-the-interfaces-language.test.js`
    - reading what was typed
        - ${locale}: "${typed}" is ${stored}
        - "${typed}" is not guessed at
        - a text of a hundred thousand spaces is read at once
    - writing a stored amount
        - ${locale}: ${stored} shows "${shown}"
        - what is written is read back as the same amount
- `packages/ui-vue/tests/component/creating-an-add-on-takes-what-is-typed.test.ts`
    - what is typed is what is stored
        - prices, the first day and the name
        - a price in the interface’s language
        - an emptied price is no price, and an emptied first day is none yet

<!-- END proof -->

### SC-UI-039 — An editor with a button that saves writes nothing before it is pressed

🟢 Such an editor keeps unsaved work across the steps of a wizard, and a step only moves on when the
save actually succeeded: a refused save leaves what was typed in the form, with the reason beside
it. The pricing page has no such button; there a field is stored when it is left (`SC-UI-037`).

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/bundles-page-owns-what-it-saves.test.ts`
    - BundlesPage loads the live plan versions the overlap check reads
        - each plan maps to its live version
    - BundlesPage writes back what a mutation returns
        - an edited label shows in the row the page owns
        - a saved version reaches the aggregate map the KPIs read
- `packages/ui-vue/tests/component/clearable-fields.test.ts`
    - clearable fields
        - the sweep finds the fields it claims to check
        - no clearable model has a string method called on it unguarded
- `packages/ui-vue/tests/component/discovery-page-keeps-the-first-edit.test.ts`
    - DiscoveryPage carries a saved translation into the next save
        - the second payload still holds the first edit
- `packages/ui-vue/tests/component/grouped-options-keep-their-defaults.test.ts`
    - a page configured with nothing still shows what it used to
        - TenantsPage renders the plan column
        - PromoCodesPage offers the four statuses in its filter
- `packages/ui-vue/tests/component/plan-wizard-keeps-its-draft.test.ts`
    - the wizard carries its unsaved draft across the two routes
        - the editor writes what was typed into the wizard, not into the page
        - the review renders the unsaved values, not the published version
        - the draft outlives the navigation between the two steps
        - cancelling clears the draft rather than leaving it for the next plan
    - a step leaves the wizard only when the write happened
        - a refused save keeps the draft and stays on the step
        - a save that succeeds clears the draft
        - publish carries the form and the checklist flags
        - a publish that does not go through keeps the draft
- `packages/ui-vue/tests/component/publishing-an-add-on-takes-what-is-typed.test.ts`
    - publishing puts on sale what the form says
        - the change note, typed and not saved
        - the dialog shows the price just typed, not the one stored before
        - with nothing typed, nothing is saved first
        - while the draft before it is still being saved › what is typed on stays a change, and the
          dialog shows what was stored
        - while the draft before it is still being saved › another version chosen: no dialog about
          the one that was left
        - the publish sends no dates: the server takes those of the draft
    - what keeps the dialog shut
        - a refused save: the reason stands at the editor, and nothing is published
        - nothing typed, but the draft cannot be read again: it says so
        - published by somebody else meanwhile: it says so, and shows the version locked
        - published for a later day meanwhile, with a price typed: it says both
        - discarded by somebody else meanwhile: the page says so, naming it
        - a last day right after the first is accepted
        - two fields wrong: both say so, the first has the focus
        - nothing complains before publishing is asked for
    - what keeps a version from being saved
        - a scheduled version without a note: the field says so, and then it is saved
        - a draft may still lack the note
        - a price nobody can read: the field has the focus, and nothing is sent
        - nothing changed: there is nothing to save
    - the dialog shows the draft the server holds
        - changed by somebody else since the page read it
        - saved, not read again, and the form set back: the saved price is the one shown
    - the publishing given up
        - the dialog cancelled: the draft stays saved, nothing is published
        - the second factor cancelled: the dialog stays, nothing is published
        - a refused publish says why in the dialog
    - a second attempt in the same dialog
        - a wrong code, then the right one: published once, and the hints stay
        - refused, then accepted: the reason goes, and the version is on sale
    - pressed twice
        - the editor’s button saves once
        - the dialog’s button publishes once
    - the dialog is the last check, not a second form
        - it asks for nothing the form already has
        - a first version: its days, prices and offer, and nothing to compare
        - a version that ends, and one offered to nobody publicly
        - a price not set is said, not shown as zero
        - a plan with a price of its own for the add-on is named with it
        - a plan whose own price says there is none has none
        - a price of its own that names no plan applies to none, and is not shown
        - a first version: its features and quotas, with names and amounts
        - a quota without a limit is said, not shown as minus one
        - %s that gives nothing says so
        - which plans it goes with: $says
        - other plans than its predecessor: both are said
        - from chosen plans to every one
        - the same plans in another order are no change
        - a predecessor without an end stops the day before
        - a predecessor with an end keeps it
        - the changes are in the operator’s words
        - the same content twice: it says so
    - what has to be confirmed first
        - $price has to be meant
        - $price is not zero
        - a dearer version can be published once the operator says so
        - a cheaper one needs no such word
    - after the save
        - the form has nothing left to save, and a second change counts from it
        - a version without a first day is saved, for the date is only needed to publish
- `packages/ui-vue/tests/kv-store.test.js`
    - defaultKvStore
        - without localStorage it is a no-op store
        - a throwing localStorage getter does not escape
        - reads and writes go through when localStorage works
        - a failing write is swallowed — quota or private mode
        - a failing read yields null rather than throwing
- `packages/ui-vue/tests/use-plan-editor.test.js`
    - usePlanEditor — Discovery (availableFeatures)
        - lists all catalog features with correct marker flags
        - featuresByTier groups + sorts by tier order
        - features without tier land in OTHER group at the end
        - manifest without features block: empty but no crash
    - usePlanEditor — toggleFeature
        - toggle add + remove
        - toggle on plannedOnly feature is ignored (no state change)
        - nonRegressive: inherited feature cannot be removed
        - nonRegressive=false: inherited feature may be removed
    - usePlanEditor — validateDraft + snapshot
        - snapshot returns sorted selection
        - validateDraft accepts a clean selection
        - validateDraft throws PlannedOnlyFeatureError when (e.g. via direct set) a plannedOnly key
          is present
- `packages/ui-vue/tests/use-steps.test.js`
    - a linear wizard knows where it is
        - it starts on the first step
        - every step is done, current or upcoming
        - back on the first step is refused rather than wrapping around
        - next on the last step is refused
        - reset takes it back to the start
    - a guarded step refuses to advance
        - the guard stops the move and says so
        - a click on a next button the guard refuses moves nothing
        - the same predicate answers the button and the move
    - focus follows the step
        - advancing puts focus on the new heading
        - going back puts focus on the heading too
        - a refused move does not move focus
        - the heading is focusable without joining the tab order
    - a wizard with no steps is a mistake, not an empty wizard
        - it refuses to be built
- `packages/ui-vue/tests/use-subscription-draft.test.js`
    - useSubscriptionDraft — plan selection
        - selectedPlan is null before selection
        - setPlan removes bundles incompatible with the new plan
        - setPlan keeps universally compatible bundles
    - useSubscriptionDraft — the line of the plan
        - counts what the plan includes and leaves the words to the page
    - useSubscriptionDraft — cycle toggle
        - Monthly uses monthlyNet, Yearly uses yearlyNet
        - yearSavings = 12*monthly − yearly
        - a plan without a yearly price is not sold yearly, and costs nothing to show
        - a bundle without a price for the cycle is neither charged nor sent, until its cycle is
          back
    - useSubscriptionDraft — Bundles
        - Bundle toggle marks bundle + activates its features
        - Bundle deselect removes activated features again
        - Bundle price flows into subtotalNet
    - useSubscriptionDraft — an add-on costs the chosen plan's price
        - beside a plan with an override it is charged that plan's price
        - follows the plan when the draft changes it
        - with no price beside the plan in the rhythm is neither charged nor sent, rather than 0
        - priced through one plan only is charged beside it, and dropped for a plan without it
        - is not charged while no plan is chosen, since its price depends on the plan
    - useSubscriptionDraft — Promo-Discount
        - the discount is the net amount the server previewed, off the plan and not the bundles
        - a discount above the plan price stops at the plan price
        - changing the plan or the cycle forgets the preview, and keeps the code
        - choosing the plan and cycle already chosen keeps the preview
        - clearPromo removes discount + sets status idle
        - setPromoCode clears a previous valid status
    - useSubscriptionDraft — toApiPayload
        - serializes plan + cycle + bundle version IDs
        - without bundle selection bundleVersionIds is missing from the payload
        - serializes promoCode only when status is valid
        - throws when plan is not set
    - useSubscriptionDraft — redundant (covered) bundles
        - covered bundle does not flow into bundlesNet nor into the breakdown
        - covered bundle is missing from toApiPayload().bundleVersionIds
        - deselecting the covering bundle charges the other one again
        - mutual coverage Y={C},Z={C} → exactly ONE bundle charged + sent
    - useSubscriptionDraft — isDirty
        - false with fresh state
        - true as soon as a bundle is added

<!-- END proof -->

### SC-UI-040 — A price of a plan is typed and read in the language of the interface

🟢 💰 The editor of a plan version takes its two prices as the one of an add-on does (`SC-UI-038`):
19,90 and 19.90 are the same amount, 1.234,56 is read in German and 1,234.56 in English, and an
amount nobody can read for certain is refused at its field, which keeps what was typed. Until it is
put right the version goes no further.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/the-plans-page-says-what-is-true.test.ts`
    - a price typed into the editor
        - in %s, %s is stored as %s
        - that nobody can read keeps the editor open and says so at the field

<!-- END proof -->

### SC-UI-041 — What is published is the plan version that is stored, and the dialog shows it

🟢 💰 The dialog on the page of a plan reads the draft again before it opens and shows its days, its
prices and its change note, so an operator confirms what goes on sale and not what the page held. A
draft without its note is not published there: the dialog says what is missing and leads to the
editor. Where somebody else published or discarded the draft meanwhile, nothing is published and the
page says which of the two happened. A new version that somebody else's went ahead of is stored as a
draft and published once it is confirmed beside that one. Versions are shown and written under the
plan they are of, also where another plan is opened before the answer arrives.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/each-plan-keeps-its-own.test.ts`
    - a plan opened while the one before is still being read
        - shows its own versions, and its own log
        - publishes its own draft
        - does not lead into the editor that was asked for at the one before
    - a version being stored while its plan is left
        - is published under the name of its own plan
- `packages/ui-vue/tests/component/publishing-a-plan-takes-what-is-stored.test.ts`
    - the dialog on the page of a plan
        - says what is stored, also what somebody else stored since the page was opened
        - publishes once the code is entered, and says so
        - is not confirmed without a change note: %s
        - is not opened for a draft somebody else has %s
        - is not opened where the draft cannot be read, and the page says why
        - speaks of a version before only where there is one
        - says how long the version before is sold: one %s
        - asks for a word on a price of zero only where a price is zero
        - names the price the refusal names, where the draft was made dearer meanwhile
        - lists what a refused version takes away in the words of the reader
    - the review of a version
        - stores what was reviewed before it publishes
        - does not publish without a change note: %s
        - of one published and not on sale yet only saves it
        - of one published and not on sale yet › stores another price where the plan has %s
        - of one published and not on sale yet › is not saved without a change note
        - of one published and not on sale yet › does not move to a day gone by, where no version is
          before it
        - of one published and not on sale yet › is not asked about a gap that an earlier write left
        - says that a draft was published meanwhile, and publishes it no second time
        - of a new version, while somebody else publishes one › stops before the version nobody has
          seen beside theirs is sold
        - of a new version, while somebody else publishes one › publishes it once it is confirmed
          under its own number
        - of a new version, while somebody else publishes one › asks for a later first day where
          theirs starts after it
        - of a new version, while somebody else publishes one › saves it as a draft without asking
        - keeps what was typed where the draft was discarded, and saves it as a new one
        - says what the check of the version found where it was refused for it

<!-- END proof -->
