---
title: Administration and access to it
---

Who may act on the platform, and what has to be true before they can. Most of this chapter is
about the beginning and the end of a session — bootstrapping the first administrator, requiring a
second factor, and the roles that separate a tenant's administrator from a platform one.

### SC-ADM-001 — Only a platform administrator reaches the administration surface

🟢 🔒

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/admin-guards.test.js`
    - SuperAdminGuard
        - accepts SUPER_ADMIN
        - rejects TENANT_ADMIN
        - rejects a missing user
- `packages/nest/tests/admin-manifest-module.test.js`
    - AdminManifestModule.forRoot — guard configuration
        - throws when the controller should be registered and `guards` is missing
        - accepts empty `guards: []` as an explicit auth-free choice
        - does NOT throw when `includeManifestController: false`
        - accepts a configured `guards` list
        - additionally accepts `reloadGuards` for MFA protection on reload
        - throws on missing `guards` even without an explicit includeManifestController
- `packages/nest/tests/discovery-controller.test.js`
    - DiscoveryController — GET /admin/discovery
        - returns the discovery snapshot as the body
        - sets the ETag header with snapshot.hash + scannedAt
        - returns HTTP 304 + null body on an If-None-Match match
        - returns the full snapshot when If-None-Match does not match
        - ignores an empty If-None-Match header
- `packages/nest/tests/every-operator-route-requires-the-platform-administrator.test.js`
    - every operator route the platform mounts requires the platform administrator
        - the walk reaches the operator routes of more than one composer
        - each one runs SuperAdminGuard
        - after the guards that establish the caller, never before them
        - a signed-in tenant user is refused by name, and the platform administrator passes
        - a route marked public keeps no role check, so setup and the login branding stay reachable
        - with no guards passed, a request without a caller is refused rather than let through
        - the tenant manifest keeps authentication alone
- `packages/nest/tests/saasicat-module-escape-hatches.test.js`
    - includeManifestController
        - is passed through to AdminManifestModule
        - defaults to mounting the manifest controller
- `packages/ui-vue/tests/one-way-to-authenticate.test.js`
    - the HttpClient is the only way a request gets its auth
        - there is a corpus to scan
        - no option named `getAuthToken` survives
        - nothing builds a Bearer header by hand

<!-- END proof -->

### SC-ADM-002 — A tenant-facing endpoint with no access rules configured refuses, it does not open

🟢 🔒 Failing loudly is the only safe reading; waving requests through would be silent.

_Source:_ release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/admin-manifest-module.test.js`
    - AdminManifestModule.forRoot — guard configuration
        - throws when the controller should be registered and `guards` is missing
        - accepts empty `guards: []` as an explicit auth-free choice
        - does NOT throw when `includeManifestController: false`
        - accepts a configured `guards` list
        - additionally accepts `reloadGuards` for MFA protection on reload
        - throws on missing `guards` even without an explicit includeManifestController

<!-- END proof -->

### SC-ADM-003 — The administration requires a second factor

🟢 🔒 A one-time code alongside the sign-in. A code that cannot be checked — malformed, or a stored
secret that is unreadable — is treated as wrong, and the underlying cause is recorded so it can be
diagnosed rather than leaving somebody staring at "code invalid".

_Source:_ `docs/reference/error-codes.md` · `SECURITY.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/admin-guards.test.js`
    - MfaGuard — RequireMfa decorator + header check
        - MFA_NOT_SET_UP when port enabled=false
        - MFA_REQUIRED when no X-Mfa-Code header
- `packages/nest/tests/lasting-operator-actions-require-the-second-factor.test.js`
    - what the chain Nest builds does with a request
        - a caller named by `sub` rather than `id` is checked under that name
        - a caller named only by `userId` is refused, since no resolver says to read it

<!-- END proof -->

### SC-ADM-004 — A one-time code is accepted across a small clock difference

🟢 Half a minute either way, so an administrator with a slightly wrong clock is not locked out.

_Source:_ `SECURITY.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/admin-guards.test.js`
    - MfaService — TOTP setup + verify
        - setup() generates secret + otpauth URI and persists via port
        - verify() rejects when no secret exists
        - verify() rejects an invalid code
        - disable() deletes the secret
        - isEnabled() reflects port state

<!-- END proof -->

### SC-ADM-005 — Actions with lasting consequences need the second factor and an explicit confirmation

🟢 🔒 Suspending or reactivating a tenant, acting as a tenant, exporting their data, cancelling their
subscription, and granting or withdrawing a pilot. The most serious of them ask the operator to
type the tenant's name.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/admin-guards.test.js`
    - MfaGuard — RequireMfa decorator + header check
        - SetMetadata decorator sets REQUIRE_MFA_KEY
        - passes through when endpoint is not MFA-required
        - NOT_AUTHENTICATED on missing user
        - MFA_NOT_SET_UP when port enabled=false
        - MFA_REQUIRED when no X-Mfa-Code header
        - MFA_FAILED on invalid code
        - a refusal keeps its status and its reason, and says what the interface says
        - a request without a code names the header it goes in
        - accepts a valid code
        - bypass with SAAS_PLATFORM_SKIP_MFA=1 in non-prod
        - no bypass in production
- `packages/nest/tests/lasting-operator-actions-require-the-second-factor.test.js`
    - suspending and reactivating a tenant
        - an override of the administration guards that leaves the check out does not leave it out

<!-- END proof -->

### SC-ADM-006 — Two actions require a written reason before they run

🔴 _(Withdrawn on 2026-12-15.)_ `SC-ADM-020` covers this ground, four more actions with it.
Resetting somebody's password and deactivating a user. The reason is part of the record, which is
why a confirmation can carry a value rather than only a yes.

_Source:_ release 0.26.0

### SC-ADM-007 — There is no default confirmation that answers yes

🟢 An implementation that approved everything would silently approve every deletion, revocation and
deactivation, so an installation supplies its own or gets none.

_Source:_ release 0.26.0

### SC-ADM-008 — A password that cannot be retrieved again is shown without a way to dismiss it

🟢 Giving that dialog a cancel button would let an operator throw away something they cannot get
back.

_Source:_ release 0.26.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/mfa-setup-flow.test.js`
    - MfaSetupFlow.run — first setup
        - returns secret + otpauthUri for SUPER_ADMIN
        - audit log contains issuer in changes
    - MfaSetupFlow.run — re-setup
        - rejects re-setup without confirmation (MFA_SETUP_ABORTED)
        - accepts re-setup with "yes" answer and audits MFA_SETUP_RESET
        - accepts re-setup with force=true without prompt
    - MfaSetupFlow.formatSetupResult
        - returns multi-line instructions with secret + URI
- `packages/ui-vue/tests/component/a-password-is-shown-until-it-is-taken.test.ts`
    - the password generated for the first administrator of a pilot
        - stays in a dialog with whom it is for, ${requireMfa ? 'with' : 'without'} a second factor
        - is asked to be handed over in German likewise
        - is not dismissed by Escape, a click beside it, or a button to cancel
        - is gone from the page once the operator confirms having it
        - keeps the page it stands on, and lets go of it once confirmed
        - is waited for on the page that asked for it
        - holds nobody where the pilot was refused
        - is no longer asked about by the browser once its page is gone
        - gives focus back to the button that began it, the form being gone
        - is left standing where the list fails to load again
        - gives way to the next one, which is the only one left
        - opens nothing where the operator chose one and the server answers ${what}
        - is copied without a message that repeats it
        - stays readable where the browser refuses the clipboard, and the refusal does not repeat it
        - is promised no email the platform does not send
    - the one-time password of a user
        - stands in the same dialog, with the address it is for and a way to copy it
        - is waited for on the page, and keeps it until it is confirmed
        - is none where the application answers ${what}: the reset is reported

<!-- END proof -->

### SC-ADM-009 — First-run setup stops working the moment an administrator exists

🟢 Whatever token is presented. An installation cannot be taken over after it has been bootstrapped,
and the token is compared in a way that does not leak how close a guess was.

_Source:_ `SECURITY.md`

### SC-ADM-010 — Without a setup token configured, there is no setup route

🟢 That is the correct steady state once an installation is bootstrapped, rather than a route sitting
there refusing people.

_Source:_ `SECURITY.md`

### SC-ADM-011 — The first administrator is set up with a second factor immediately

🟢 Not as a later step somebody might skip.

_Source:_ release 1.0.0-rc.4

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/mfa-setup-flow.test.js`
    - MfaSetupFlow.run — first setup
        - returns secret + otpauthUri for SUPER_ADMIN
        - audit log contains issuer in changes
    - MfaSetupFlow.run — re-setup
        - rejects re-setup without confirmation (MFA_SETUP_ABORTED)
        - accepts re-setup with "yes" answer and audits MFA_SETUP_RESET
        - accepts re-setup with force=true without prompt
    - MfaSetupFlow.formatSetupResult
        - returns multi-line instructions with secret + URI

<!-- END proof -->

### SC-ADM-012 — Test-only bypasses are ignored in production

🟢 🔒 The switches that skip the second factor and the rate limits exist for continuous integration
and are honoured only outside production. An integrator cannot add their own.

_Source:_ `SECURITY.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/admin-guards.test.js`
    - MfaGuard — RequireMfa decorator + header check
        - bypass with SAAS_PLATFORM_SKIP_MFA=1 in non-prod
        - no bypass in production

<!-- END proof -->

### SC-ADM-013 — A tenant-facing action that costs money requires the tenant's own administrator

🔴 _(Withdrawn on 2026-11-03.)_ 🔒 `SC-ADM-026` covers this ground, the billing permission with it.
Changing a plan, booking an add-on and cancelling are not things any signed-in user of a tenant may
do. Reading stays open to everyone who is signed in.

_Source:_ #212

### SC-ADM-014 — An administrator identity may live in the platform's tables or the application's

🟢 The second factor works either way, so an installation that already has an admin user table does
not have to keep a second one.

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/whoami-flow.test.js`
    - WhoAmIFlow.run
        - SUPER_ADMIN with MFA → full diagnosis
        - user not found → isSuperAdmin=false, no crash
        - production is detected
        - MFA skip visible in non-prod
        - MFA skip NOT active in production
    - WhoAmIFlow.formatResult
        - shows SUPER_ADMIN checkmark + MFA status
        - shows bypass warning when active
- `packages/nest/tests/admin-guards.test.js`
    - SuperAdminGuard
        - accepts SUPER_ADMIN
        - rejects TENANT_ADMIN
        - rejects a missing user

<!-- END proof -->

### SC-ADM-015 — The administration only offers what the application actually has

🟢 A screen or an action for something the application never declared is not shown at all.

_Source:_ release 1.0.0-rc.6

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/admin-resources-mapping.test.js`
    - the mapping
        - defaults to exactly the names that used to be hardcoded
        - a partial mapping leaves the rest at the defaults
    - a mapped delegate that does not exist fails at construction
        - and names what the client does have
        - and does not offer $connect as a candidate
        - the adapter refuses to be built with it
        - but an unmapped adapter is built even without those delegates
    - an app that calls everything something else
        - the tenant list queries and reads the mapped names
        - the detail route addresses the tenant by the mapped slug
        - the tenants a subscriber names are read in one question, a soft-deleted one included
        - no tenants named, no question asked
        - may act asks for the mapped flag and not held back, before the limit
        - may not act asks for the mapped flag off, or held back, in one condition
        - the user list filters and reads the mapped names
    - an app that matches the convention is unaffected
        - no mapping means the same queries as before
    - the mapping reaches the two places it used to stop short of
        - the relation counter defaults to the mapped users relation
        - an explicit tenantMetrics still wins
        - the subscription list selects and reads the mapped tenant columns
        - and an unmapped app still selects slug and name
    - the two relations that live on the app models
        - the tenant list reads the mapped subscription relation
        - the detail route reads it as well
        - the user list filters and reads the mapped tenant relation
        - an unmapped app is unaffected in all three
- `packages/adapter-prisma/tests/prisma-admin-resources.test.js`
    - PrismaAdminResourcesAdapter serves every standard Admin resource
    - every subscription is listed, whatever bounds the other lists
- `packages/cli/tests/manifest-cli-flow.test.js`
    - ManifestCliFlow.dump / hash / validate
        - dump returns the manifest 1:1
        - hash returns manifestHash
        - hash throws when hash is missing
        - validate ok for a clean manifest
        - validate rejects wrong schemaVersion
    - ManifestCliFlow.diff
        - null for identical hash
        - returns added/removed componentKeys
    - ManifestCliFlow.runChecks — DEFAULT_MANIFEST_CHECKS
        - clean manifest → overall=ok, all checks green
        - wrong manifestHash pattern → error, exitCode=7
        - per-tenant endpoint in TenantColumn → error
        - non-/admin route → error
        - unknown requiredCapability ref → error
        - wrong Capability pattern → error
        - SCREAMING_SNAKE_CASE actionKey now violates domain.action → error
        - formatReport shows severity icons + paths
    - the manifest commands print what the port answers
        - dump prints the manifest itself
        - hash prints the hash
        - validate reads the manifest before it judges it
- `packages/nest/tests/admin-resources.test.js`
    - a suspension is the platform's record
        - suspending records the reason with its note and who, audits it, and answers the state
        - a second suspension is refused, and the first keeps its note
        - suspending a tenant whose deletion has begun is refused, and nothing is recorded or
          audited
        - another tenant's deletion leaves a suspension of this one as it is
        - reactivating lifts the suspension and leaves an overdue invoice holding
        - reactivating a tenant that is not suspended is refused
        - an unknown tenant is refused by name
    - the administration reads each tenant with the platform's state
        - every row carries its state, and a suspended tenant is not active
        - the active and suspended filters are answered here, from the state
        - a suspended tenant past the first page is still found, and an active one is not lost
        - suspended or deactivated is one list, cut once, newest first
        - a port that ignores the filter still lists no suspended tenant as active
        - a status the platform does not answer goes to the application as it was
        - the platform's own filters cannot be set by the caller
        - the detail carries the state too
    - the detail names every reason a tenant is held back for
        - the oldest first, a suspension with its note and an invoice by its number and subscriber
        - an invoice where invoices cannot be read is named as none, and the reason stays
        - none for a tenant held back by nothing
- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - where the cancellation is served
        - beside the invoices’ documents, announced as invoices.cancel with its audit action
        - nowhere the administration shows no tenants
- `packages/nest/tests/an-operator-corrects-a-subscriber-in-the-administration.test.js`
    - every subscriber route
        - the corrections are announced beside the subscriber view, and only there
- `packages/nest/tests/an-operator-finds-a-subscriber.test.js`
    - where the list and the record are served
        - beside the subscriber view, its page announced under the same capability
- `packages/nest/tests/an-operator-mails-a-payment-link-over-the-route.test.js`
    - where the mailing of a payment link is served, and the route the link leads to
        - with the block, the mail and the links of ${linksOf}, announced with its audit action
        - nowhere without the block, nor announced there
        - with the block and without ${without}, the start is refused and names it
- `packages/nest/tests/an-operator-reads-and-pays-out-a-credit.test.js`
    - the manifest
        - announces the credits and the payout where they are served, and neither where they are not
- `packages/nest/tests/an-operator-reads-the-invoice-register.test.js`
    - where the register is served
        - beside the invoices’ documents, its page announced under invoices.read
        - nowhere the administration shows no tenants, or no invoices are issued
- `packages/nest/tests/an-operator-reads-the-open-items.test.js`
    - where the open items are served
        - beside the credits and the cases to reconcile, and nowhere what collections bring is not
          recorded
        - its page announced under payments.read where they are served
- `packages/nest/tests/an-operator-reconciles-what-matched-nothing.test.js`
    - the manifest
        - announces the cases, their closing and the payments where they are served, and none where
          they are not
- `packages/nest/tests/an-operator-sees-a-tenants-subscriber.test.js`
    - where the view is served
        - without ${without}, neither the routes nor the capabilities exist
- `packages/nest/tests/an-operator-writes-off-an-invoice-over-the-route.test.js`
    - where the write-off is served
        - beside the cancellation where payments are recorded, announced with its audit action
        - nowhere payments are not recorded, nor announced there
        - nowhere the administration shows no tenants
- `packages/nest/tests/maintenance-is-wired-where-it-is-turned-on.test.js`
    - the screen the administration offers
        - one that does not, does not — so the screen is not offered
- `packages/nest/tests/tenant-manifest.test.js`
    - TenantManifestService
        - returns a snapshot with filtered NavItems (feature gate)
        - sorts NavItems by order ASC, default 100
        - requiresFeature as an array = logical OR
        - registerNavItem is idempotent (same id overwrites)
    - SaaSiCatModule + tenantManifest
        - tenantManifest without defaultPlanId/resolver throws
        - tenantManifest + defaultPlanId registers controller + service
- `packages/ui-vue/tests/a-change-not-made-is-worded.test.js`
    - useChangesNotMade, on the tenant’s page
        - where the manifest announces it, the changes are read for the tenant
        - with ${label}, nothing is asked and nothing is shown
        - an answer for the tenant left behind never shows under the next one
        - a tenant the server does not know shows nothing, and no error
        - ${why} is an error
- `packages/ui-vue/tests/an-operator-cancels-an-invoice.test.js`
    - where cancelling is offered
        - ${what}: ${offered ? 'at an invoice that stands' : 'nowhere'}
        - never at a cancellation invoice, wherever it is served
- `packages/ui-vue/tests/an-operator-deletes-a-tenant.test.js`
    - whether the flow offers the deletion
        - ${what}: ${offer ?? 'not offered'}
        - it follows where the deletion stands
        - where it is not offered it does not open either
- `packages/ui-vue/tests/an-operator-sends-a-payment-link.test.js`
    - where the sending is offered
        - ${what}: ${offered ? 'at an invoice that owes' : 'nowhere'}
        - not while the subscriber has a live tenant
        - not at an invoice that owes nothing still pursued
- `packages/ui-vue/tests/an-operator-writes-off-an-invoice.test.js`
    - where writing off is offered
        - ${what}: ${offered ? 'at an invoice that owes' : 'nowhere'}
        - not while the subscriber has a live tenant
        - not at an invoice that owes nothing still pursued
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
- `packages/ui-vue/tests/component/a-link-to-a-standard-page-goes-where-the-navigation-does.test.ts`
    - a link from one standard page to another
        - below the shell, goes where the shell’s navigation puts the page
        - outside any shell, goes to each page’s default route
    - a tenant’s page
        - goes back to the list of tenants where the shell put it
    - a record is linked to beside its list, wherever the shell put that
        - a subscriber’s, from the list of subscribers
        - a subscriber’s, from its tenant
        - a tenant’s, from its subscriber
    - a tile of the dashboard
        - goes where the shell put the page, and an own page where the manifest puts it
        - goes to the page’s default route where the shell put it nowhere else
- `packages/ui-vue/tests/component/an-operator-corrects-the-subscriber.test.ts`
    - the operator corrects the subscriber in its record
        - without the capability, nothing is offered and no history is shown
- `packages/ui-vue/tests/component/an-operator-pays-out-a-credit.test.ts`
    - the subscriber's record shows its credits
        - without the capabilities, shows nothing and reads nothing, and offers no payout with the
          view alone
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - retiring a version in the plan cockpit
        - is not offered where the platform does not serve it
- `packages/ui-vue/tests/component/an-operator-retires-an-add-on-version.test.ts`
    - retiring an add-on version where the add-on is managed
        - is offered on the version no longer on sale
        - is not offered on the version on sale
        - is not offered where the platform does not serve it
        - says on a version that it was retired, onto which version, and how far that has come
        - says so where the announcements could not be read
        - shows the replacement, its list prices, the dates and whom it misses before anything is
          sent
        - writes the list prices in the currency the installation sells in
        - an add-on with no version on sale says so, and asks for no preview
        - a blocker is said in words, and nothing can be announced
        - announcing asks for the code, names the bookings shown, and says what was sent
    - an add-on retirement whose replacement the plan and add-ons beside it already include
        - says beside those not told how many wait because the replacement is already included
        - in German
        - from a server that does not count it, says the reasons it counts
        - refuses the announcement in the cockpit’s words, not the server’s
        - in German
        - beside bookings the replacement cannot run for, says both apart
    - a deleted add-on
        - reads "Deleted", in its row and in the status filter
- `packages/ui-vue/tests/component/an-operator-sends-a-payment-link.test.ts`
    - where the record offers to send a payment link
        - at none where the platform does not serve it
- `packages/ui-vue/tests/component/an-operator-writes-off-an-invoice.test.ts`
    - the invoices in the record of a former customer
        - offer no write-off where the platform does not serve it
- `packages/ui-vue/tests/component/lists-mark-a-held-back-subscriber.test.ts`
    - the tenant list
        - marks the tenants held back, each with its reason, and asks once for the page
        - without a tax adapter it asks nothing and marks nobody
    - the subscription list
        - marks the tenant of each subscription held back, beside its name
- `packages/ui-vue/tests/component/lists-mark-an-uncharged-subscription.test.ts`
    - marks the tenant nobody charges, and asks once for the page
    - where the platform writes no contracts it asks nothing and marks nobody
    - says that the answer could not be read, and marks the tenant once it can
    - the notice of the subscription list
        - is not there where every subscription has its contract
        - for %j says "%s"
        - for %j says it in German: "%s"
        - its switch shows only those, and all again
        - says that the subscriptions could not be read rather than showing none
- `packages/ui-vue/tests/component/maintenance-page-and-lock-banner.test.ts`
    - the lock strip in the administration’s shell
        - an installation that keeps no windows is not asked about them
- `packages/ui-vue/tests/component/subscriber-record-shows-the-account.test.ts`
    - the subscriber's record shows its account
        - moving to another subscriber shows nothing of the first one's account while the next one's
          is read
        - whose account it is, and each charge in the order the platform serves them
        - an amount is shown in the currency it was charged in
        - a subscriber without charges says so
        - a read that fails says so, and a retry asks again
        - without the capability, nothing is asked and no section is shown
- `packages/ui-vue/tests/component/subscriber-record-shows-the-contracts.test.ts`
    - the subscriber's record shows its contracts
        - one timeline per tenant, the latest start first, each naming what it changed and where its
          confirmation stands
        - writes the days of contracts and invoices in German as German does
        - marks the contracts in force on a day picked, and says so when none was
        - a contract superseded before it began says it was never in force, and is marked on no day
        - a contract ended as it began, its subscription over before it, says why it was never in
          force
        - opens the contract its address names, and brings it into view
        - brings the contract its address names into view when the record answers after the
          contracts
        - brings the contract its address names into view once, however often the record and its
          contracts are read again
        - brings the contract into view where it shows only on a later read
        - says when a contract was concluded and until when its minimum term runs as the
          installation’s days
        - names a notice period of %i as a length
        - names the day the plan’s price holds from on its line, in the installation’s zone, and on
          no other
        - opens a contract into what it froze: its lines with where each came from, its invoices and
          its ids
        - leads to the catalogue, and back to the list, where the shell put those pages
        - leads to no catalogue page the platform does not serve
        - shows each line’s features and quotas, and filters the lines by them
        - copies an id, and says whether the browser let it
        - a confirmation that no longer matches its checksum is said at the contract, and not
          offered
        - a confirmation not archived yet, or not due, is said and not offered
        - a contract superseded before it began and before it was confirmed points to its successor
          for the confirmation
        - downloads an intact confirmation under the name it was archived with
        - a confirmation and an invoice made in a test operation are named a test, and live ones as
          before
        - a download that fails says so, and saves nothing
        - a contract that fails to load says so
        - opening another contract closes the first, and reads the one opened
        - nothing of them where the platform does not serve them
    - the subscriber's record downloads an invoice's document
        - only where the platform serves it, the cancellation beside it or not
        - only for an invoice whose document is archived
        - beside the invoice, under the name it was issued with
- `packages/ui-vue/tests/component/tenant-detail-shows-the-subscriber.test.ts`
    - the tenant detail shows the tenant's subscriber
        - whom the contracts are concluded with, and the way into its record
        - a warning names each reason the next contract is held back
        - a tenant without a subscriber says so, and offers no record
        - a read that fails says so
        - without the capability, nothing is asked and no section is shown
- `packages/ui-vue/tests/component/the-menu-opens-one-section-at-a-time.test.ts`
    - what stands in the menu without a head
        - a section whose pages the operator may not see is not there
- `packages/ui-vue/tests/manifest-loader.test.js`
    - ManifestLoader.load — first call
        - GET without If-None-Match, persists body + ETag
        - the client's auth header reaches the request untouched
        - storageKeyPrefix isolates caches
    - ManifestLoader.load — cache hit (304)
        - sends If-None-Match + returns cached body on 304
        - a 304 whose cached body is gone is repaired, not reported
        - a cached body that no longer parses is repaired the same way
        - a 304 to a request that carried no ETag is a server fault, and is reported
        - a server answering 304 unconditionally is reported after one repair, not looped on
    - ManifestLoader.load — refresh (200 with new ETag)
        - 200 overwrites cache with new body + ETag
    - ManifestLoader.clearCache
        - deletes body + ETag from storage
    - ManifestLoader.readCachedBody
        - returns null on empty cache
        - returns {etag, body} after a successful load
    - ManifestLoader — the client authenticates, per request
        - a token acquired after construction reaches the next request
        - a token that changes between requests is not cached
- `packages/ui-vue/tests/manifest-store-factory.test.js`
    - createManifestStore — Happy Path
        - initial: manifest=null, loaded=false, loading=false
        - ensureLoaded triggers load + sets loaded=true
        - ensureLoaded is idempotent — second call does not load again
        - parallel ensureLoaded calls share the same inflight promise
    - createManifestStore — error path
        - ensureLoaded rejects with the original error, state is still set
        - parallel ensureLoaded calls all reject with the same error
    - createManifestStore — clearCache + reload
        - clearCache clears manifest, loaded, loader cache
        - reload forces a re-load
    - createManifestStore — store ID override
        - uses the given `id`, so parallel stores are isolated
- `packages/ui-vue/tests/nav-builder.test.js`
    - buildRoutes — StandardPages filter
        - lists enabled StandardPages with Capability=true
        - rejects disabled pages
        - rejects pages without Capability
        - default routes from DEFAULT_STANDARD_PAGE_ROUTES
        - does not expose the removed planVersions standard page
        - ignores standard pages unsupported by this UI build
        - standardPageRoutes override
        - a page linking to another resolves it as the navigation does
        - isStandard=true for StandardPages
    - buildRoutes — ProjectPages
        - lists a ProjectPage without requiredCapability
        - rejects a ProjectPage with a missing Capability
        - lists a ProjectPage with a satisfied Capability
        - navSection is passed through
        - availableExtensions filters out ProjectPages with an unknown componentKey
        - availableExtensions keeps ProjectPages with a known componentKey
    - buildSidebar — section grouping
        - sectionOrder wins, the rest alphabetical
        - sectionOrder override via second parameter
        - items within a section without mutation
    - resolveExtension
        - returns the registered component
        - null for an unknown key
- `packages/ui-vue/tests/resource-registry.test.js`
    - createResourceRegistry — the http requirement
        - refuses to be built without a client, rather than reaching for fetch
        - the message names the two clients the package ships
    - createResourceRegistry — a registry without a project to name
        - every platform resource builds from apiBase and locale alone
        - and the plan list it hands out addresses the catalogue
    - createResourceRegistry — reaching a resource
        - hands out the operations of the resource asked for
        - an unknown key fails by name, listing what there is
        - keys() reports what it can answer for
        - asking twice gives the same operations
        - a context getter is read per call
    - createResourceRegistry — overrides
        - a context override redirects one resource and leaves the others
        - an http override sends one resource through another client
        - one operation is wrapped and the other five stay the platform’s
        - the wrapper may answer without calling the platform at all
        - overriding a resource that does not exist fails at boot too
        - an override named after an Object prototype key is still rejected
        - an operation named after Object.prototype does not exist either
        - overriding an operation that does not exist fails at boot, not at click
    - platformResources
        - is what the shell registers, and every entry is a resource
    - registry.bind — an override for one page instance
        - the instance wrapper runs outside the app wrapper, and both run
        - an instance context wins over the app context for that page only
        - binding one operation leaves the others on the platform implementation
        - an unknown resource says so instead of returning something inert
- `packages/ui-vue/tests/use-maintenance.test.js`
    - the shell asking whether tenants are locked out
        - asks nothing where the installation keeps no windows
- `packages/ui-vue/tests/use-subscriber-account.test.js`
    - useSubscriberAccount
        - where the manifest announces the account, it is read for the subscriber
        - with ${label}, nothing is asked and nothing is shown
        - a manifest that arrives later brings the account with it
        - another subscriber is another account
        - without a subscriber, nothing is asked
        - a read that fails leaves an error and no account
- `packages/ui-vue/tests/use-subscriber-attention.test.js`
    - useSubscriberAttention
        - asks once for the tenants shown, and answers each by its id
        - with ${label}, nothing is asked and nobody is held back
        - an empty list asks nothing
        - another page of tenants is asked about again
        - a read that fails leaves an error, and nobody marked
- `packages/ui-vue/tests/use-subscriber-corrections.test.js`
    - useSubscriberCorrections
        - where the manifest announces the corrections, the history is read for the subscriber
        - with ${label}, nothing is offered and nothing is read
        - a check is offered only where a tax adapter decides
        - a correction goes out with the second factor, is announced, and the subscriber and its
          history are read again
        - after a correction, the service's answer — ${found} — is announced as such, the correction
          beneath it
        - stepping back from the second factor writes nothing, announces nothing and answers null
        - a correction the server refuses rejects, so the dialog keeps the form and shows why
        - ${what} goes to the subscriber it was confirmed on, though the page moved on during the
          second factor
        - a correction stands though its announcement throws: answered, read again, the throw raised
          apart
        - a failed check whose announcement throws still settles: nothing read again, the throw
          raised apart
        - a change of business status goes out with the second factor and is announced
        - a check needs no second factor, announces what the service found, and reads again
        - a check that fails is reported, and nothing is read again
- `packages/ui-vue/tests/use-subscriber-credits.test.js`
    - the credits of a subscriber
        - are read where the platform serves them
        - are neither read nor offered where it does not, and a payout only with both
    - a payout
        - is recorded behind the second factor, announced, and the credits read again
        - where the operator steps back from the second factor records nothing and answers null
        - that fails rejects, so the dialog keeps the form, and announces nothing
        - belongs to the subscriber it was asked on, even if the page moved on meanwhile
- `packages/ui-vue/tests/use-subscribers.test.js`
    - useSubscribers
        - reads every subscriber at once
        - a search typed reads the list again from its first page
        - narrowed to those without a live tenant, asks for exactly those
        - the next page is added after the last subscriber read
        - a page read for a search no longer asked is dropped
        - a page on its way when the list is read again is dropped
        - two calls for the next page add it once
        - a next page that fails after the list was read again is not that list’s error
        - a next page that fails is shown as the list’s error, not thrown
    - useSubscriberRecord
        - where subscribers are served, the record is read for the subscriber on screen
        - with ${label}, nothing is asked
        - without a subscriber, nothing is asked
- `packages/ui-vue/tests/use-subscriptions-without-contract.test.js`
    - useSubscriptionsWithoutContract
        - asks once for the tenants shown, and says of each whether nobody charges it
        - with ${label}, nothing is asked and nobody is marked
        - an empty list asks nothing
        - a read that fails leaves an error and nobody marked, and asked again it answers
- `packages/ui-vue/tests/use-tenant-deletion.test.js`
    - useTenantDeletion — on the tenant's page
        - where the manifest announces it, it is read for the tenant
        - with ${label}, nothing is asked and nothing is shown
        - another tenant is another deletion, and no tenant asks nothing
        - a tenant the server does not know shows nothing, and no error
        - ${why} is an error, with nothing shown
    - useSubscriberDeletions — in the subscriber's record
        - where the manifest announces it, the deletions of the subscriber's tenants are read
        - with ${label}, nothing is asked and none is shown
        - a subscriber the server does not know shows none, and no error
        - a read that fails otherwise is an error, with none shown
- `packages/ui-vue/tests/use-tenant-subscriber.test.js`
    - useTenantSubscriber
        - where the manifest announces the subscriber, it is read for the tenant
        - with ${label}, nothing is asked and nothing is shown
        - another tenant is another subscriber, and no tenant asks nothing
        - a read that fails leaves an error and no subscriber

<!-- END proof -->

### SC-ADM-070 — The manifest check accepts every capability the platform names

🟢 An application announces what the platform serves under the key the platform gives it, so a check
that refused such a key would blame the application for a name it did not choose. A key is two or
more words joined by dots, each beginning with a lower-case letter, with hyphens only inside a word:
`tenants.read`, `invoices.write-off`. A tenant action's key has the same form. `manifest check` and
the manifest's JSON Schema go by one statement of it, so neither accepts what the other refuses.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/a-capability-of-the-platform-passes-the-manifest-check.test.js`
    - the platform exports capabilities to hold against the check
    - ${name} passes the manifest check
    - a key of any length is judged in time that grows with its length
    - the form of ${what}
        - accepts ${why}
        - refuses ${why}, and names it

<!-- END proof -->

### SC-ADM-016 — Signing out ends the session

🟢 It used to leave the operator looking at a sign-in form while still signed in.

_Source:_ release 0.22.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/sign-out-ends-the-session.test.ts`
    - AdminManifestErrorPage sign-out
        - calls the login adapter’s logout before leaving for /login
        - says so loudly when the app supplied no way to end the session
        - an explicit onLogout prop still wins over the default
    - AdminLayout sign-out
        - ends the session when no @logout listener is attached
        - defers to the app when one is
        - also defers when the listener was attached with @logout.once
    - sign-out and the cached manifest
        - discards the manifest, and does so even when logout rejects
    - handlers hand their promise back to Vue
        - a rejecting %s prop reaches Vue’s error handler

<!-- END proof -->

### SC-ADM-017 — An expired session offers a fresh sign-in once, not in a loop

🟢 Repeating it forever is how a rejected session becomes an unbreakable login loop.

_Source:_ release 0.22.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/navigation-guard.test.js`
    - buildNavigationGuard — auth path
        - returns null when neither authGuard nor manifestGuard is set
        - redirects to onUnauthenticated() when isAuthenticated is false
        - lets public routes bypass the auth guard
        - redirects to onUnauthenticated when isSuperAdmin is false
    - buildNavigationGuard — manifest fail-closed
        - redirects to errorRoute when ensureLoaded rejects and errorRoute is set
        - avoids redirect loop: when the current route is already errorRoute, returns true
        - falls back to render-allow + console.error when NO errorRoute is set
        - lets the render through when ensureLoaded resolves successfully
    - buildNavigationGuard — expired session vs broken manifest
        - 401 from the manifest load routes to login, not to the error page
        - 403 is treated the same way
        - a genuine manifest failure still fails closed to the error page
        - an error without a status stays on the fail-closed path
        - without an authGuard a 401 still reaches the error page
    - buildNavigationGuard — no login loop on a persistent manifest 401
        - first 401 offers a re-login, the second stops the circle
        - a successful load re-arms the redirect for a later expiry
        - concurrent navigations on one rejection share the login redirect
        - the second attempt fails closed once the operator has seen login
        - a cached error instance does not resurrect the login loop
        - a later, different rejection still fails closed

<!-- END proof -->

### SC-ADM-018 — A one-time code that was just accepted can currently be accepted again

🟢 Within its validity window. This is a known limitation, named rather than left to be discovered,
and the ordering of the checks plus transport encryption are the current mitigations.

_Source:_ `SECURITY.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/admin-guards.test.js`
    - MfaService — TOTP setup + verify
        - setup() generates secret + otpauth URI and persists via port
        - verify() rejects when no secret exists
        - verify() rejects an invalid code
        - disable() deletes the secret
        - isEnabled() reflects port state

<!-- END proof -->

### SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor

🟢 🔒 Deleting a tenant before its recorded date (`SC-ADM-020`), cancelling an invoice and joining a
returning customer's tenant to the subscriber it had (`SC-ADM-027`). Each also needs an explicit
confirmation, and deleting a tenant early asks the operator to type the tenant's name. A deletion
date is not scheduled or withdrawn by hand: it is recorded when a subscription ends and lifted by a
new one (`SC-CANC-027`, `SC-CANC-039`). The actions that were there before are `SC-ADM-005`'s.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/invoice-cancel-cli-flow.test.js`
    - the preview is the command, and the cancellation the second one
        - with --apply it asks for the second factor and the confirmation, cancels as the operator
          and records it
- `packages/cli/tests/subscriber-join-cli-flow.test.js`
    - the preview is the command, and the join the second one
        - with --apply it asks for the second factor and the confirmation, joins as the operator and
          records it
- `packages/cli/tests/tenants-commands-as-typed.test.js`
    - tenants delete-now, typed into a shell
        - writes nothing without the second factor: a wrong code, or none enrolled
        - writes nothing against production that is not confirmed, and does where there is none to
          confirm
    - tenants resume-deletion, typed into a shell
        - writes nothing with a wrong code
- `packages/cli/tests/tenants-delete-now-cli-flow.test.js`
    - what is asked for before a tenant is deleted
        - the identity, the second factor and the confirmation, in this order, before the tenant is
          looked up
        - where ${step} refuses, neither the application nor the service is asked
        - whom it acts as, where --as names somebody
- `packages/cli/tests/tenants-resume-deletion-cli-flow.test.js`
    - what is asked for before a deletion is resumed
        - the identity, the second factor and the confirmation, in this order, before the service
        - where ${step} refuses, the service is not asked
- `packages/core/tests/an-operator-deletes-a-tenant.test.js`
    - the operator types the name of the tenant to delete
        - ${name}: ${matches ? 'taken' : 'not taken'}
- `packages/nest/tests/an-operator-brings-a-deletion-forward.test.js`
    - a deletion the operator confirmed
        - is recorded with the operator by role, their reason as written and what the tenant keeps
        - closes the tenant for everybody, the operator acting as it included, and erases nothing
          yet
        - is carried out by the next run, weeks before the day, and nothing kept names who confirmed
          it
        - is written to the audit log after it began: who, which day and what kind, never the reason
        - stands where the audit log cannot be written, and the log says so
        - needs no audit log
        - can be confirmed until the last moment before the day, and a while after it was shown
        - is not confirmed at the first moment of the day, which is the run’s
    - what the confirmation lacks
        - the name typed as ${JSON.stringify(typedName)}
        - the kind of reason given as ${JSON.stringify(category)}
        - that the deletion was due, before its day
        - the reason given as ${JSON.stringify(reason)}
        - a reason of 501 characters
        - a reason with a character the database refuses
        - everything: the name is asked for first
        - everything but the name: the kind of reason is asked for next
        - ${what} is taken
- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - who deletes a tenant through the administration
        - ${on.name}: ${who} is refused both, with a valid code too, and is not told whether there
          is such a tenant
        - ${on.name}: an operator ${how} looks and does not delete, and is not told whether there is
          such a tenant
        - ${on.name}: the operator with a valid code deletes it
        - everything is read across the tenants, outside the policy that keeps them apart
    - what reaches the deletion of a request
        - ${here}: a body that confirms nothing is refused with the preview to confirm, never as a
          failure
        - ${here}: a field that holds no text is refused as a missing one, by the deletion’s own
          code
        - ${here}: what is given arrives as it was written, and a field nobody asked for changes
          nothing
        - ${on.name}: the preview asks for nothing, and a body beside it changes nothing
- `packages/ui-vue/tests/an-operator-cancels-an-invoice.test.js`
    - the subscribers descriptor
        - cancels with the second factor and the preview’s digest
    - cancelling an invoice
        - is confirmed behind the second factor with the request previewed and its digest,
          announced, and read again
- `packages/ui-vue/tests/an-operator-deletes-a-tenant.test.js`
    - the tenants descriptor
        - deletes with the second factor and what the operator confirmed
    - deleting the tenant
        - asks for the second factor, sends what was shown and given, says so and reads the page
          again
        - a wrong code is asked for again, and the same request goes with the next one
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - an invoice cancelled from the subscriber’s record
        - is confirmed behind the second factor with the preview’s digest, announced, and the
          invoices read again
- `packages/ui-vue/tests/component/an-operator-deletes-a-tenant.test.ts`
    - confirming
        - asks for the second factor, sends what was shown and given, and the page says it has begun
- `packages/ui-vue/tests/component/an-operator-reads-the-invoice-register.test.ts`
    - an invoice cancelled from the register
        - reads the subscriber’s record each time the dialog opens, for the same subscriber too
        - reads its subscriber’s record for the dialog, is confirmed behind the second factor, and
          the register read again
- `packages/ui-vue/tests/component/an-operator-reads-the-open-items.test.ts`
    - a credit paid out from the open items
        - is recorded for its subscriber behind the second factor, and the credits and totals are
          read again
- `packages/ui-vue/tests/use-open-items.test.js`
    - useOpenItems
        - a credit is paid out for its subscriber behind the second factor, and the credits and
          totals read again
- `packages/ui-vue/tests/use-subscriber-join.test.js`
    - useSubscriberJoin
        - joins behind the second factor, announces where it went, and hands the result on
- `examples/notesapp/tests/integration/an-operator-deletes-a-tenant-from-the-command-line.integration.test.mjs`
    - the operator of the notes app at its command line, on PostgreSQL
        - deletes a tenant before its day: shown first, then with the code, and never without it
        - resumes it where a run halted it over a lost invoice: shown first, then with the loss
          accepted

<!-- END proof -->

### SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them

🟢 Resetting somebody's password, deactivating a user, cancelling an invoice, correcting a
subscriber's legal identity (`SC-SUB-017`), joining a tenant to the subscriber a returning customer
had (`SC-ADM-027`), and deleting a tenant before the deletion date recorded when its subscription
ended (`SC-CANC-027`, `SC-CANC-021`). The reason is part of the record. An early deletion is for a
legal reason, such as abuse or an order from an authority, and only once the export was offered
(`SC-PRIV-024`): the operator is shown the announced date, and nothing is deleted until the operator
confirms the deletion against it. Cancelling an invoice records, beside the reason, any party detail
the replacement has to carry corrected (`SC-PRIC-143`), and an address to deliver to where the
subscriber's record no longer holds an invoice email (`SC-PRIC-094`).

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-operator-beside-a-deletion.integration.test.js`
    - the operator and whoever else decides about the tenant at that moment, against PostgreSQL
        - the tenant came back first: the operator waits, and there is no end to delete it after
        - the operator first: the return waits, and is refused as the tenant is being deleted
        - the run first as the day comes: the operator waits, and is told it has begun
        - the operator first as the day comes: the run waits, and begins no second deletion
        - two operators: the second waits, and one deletion has begun, with the first’s reason
        - a suspension first: the operator waits, and is shown the preview that names it
        - the operator first: the suspension waits, and is refused as the deletion has begun
- `packages/adapter-prisma/tests/integration/an-operator-beside-a-deletion.integration.test.js`
    - the operator and whoever else decides about the tenant at that moment, against PostgreSQL
        - the tenant came back first: the operator waits, and there is no end to delete it after
        - the operator first: the return waits, and is refused as the tenant is being deleted
        - the run first as the day comes: the operator waits, and is told it has begun
        - the operator first as the day comes: the run waits, and begins no second deletion
        - two operators: the second waits, and one deletion has begun, with the first’s reason
        - a suspension first: the operator waits, and is shown the preview that names it
        - the operator first: the suspension waits, and is refused as the deletion has begun
- `packages/cli/tests/invoice-cancel-cli-flow.test.js`
    - what the command refuses
        - without ${flag}, cancelling nothing
- `packages/cli/tests/subscriber-join-cli-flow.test.js`
    - the preview is the command, and the join the second one
        - with --apply it asks for the second factor and the confirmation, joins as the operator and
          records it
    - the command is refused
        - with --apply and no reason, before it asks for anything
- `packages/cli/tests/the-user-command-asks-for-a-written-reason.test.js`
    - a password reset and a deactivation are given a written reason
        - user ${sub} ${what} is refused before the application or the second factor is asked
        - user reset-password keeps the reason as written in its audit entry
        - user deactivate hands the reason to the application and keeps it in its audit entry
- `packages/core/tests/an-operator-deletes-a-tenant.test.js`
    - before its day, the operator deletes a tenant early
        - up to the last moment before the day in the installation
        - from the first moment of the day the run takes it, and the operator does not
        - ${name} is deleted early like any other
        - ${refusal} refuses it
        - without a recorded end there is no day to be earlier than
        - a deletion that has begun is not begun again
- `packages/nest/tests/a-subscriber-identity-is-corrected-not-replaced.test.js`
    - a correction of the legal identity
        - writes the corrected values and records the ones it replaced, why, and by whom
        - ${what} is refused, and nothing is recorded
- `packages/nest/tests/an-invoice-is-cancelled.test.js`
    - an invoice cancelled by the operator
        - is written as its preview showed it, and the preview writes nothing
        - names the subscriber as the operator corrected it, and as its legal identity was corrected
          since, not its contact details
    - a cancellation refused
        - where the subscriber can be reached at no address, until one is given
- `packages/nest/tests/an-operator-brings-a-deletion-forward.test.js`
    - a deletion the operator confirmed
        - is recorded with the operator by role, their reason as written and what the tenant keeps
        - closes the tenant for everybody, the operator acting as it included, and erases nothing
          yet
        - is carried out by the next run, weeks before the day, and nothing kept names who confirmed
          it
        - is written to the audit log after it began: who, which day and what kind, never the reason
        - stands where the audit log cannot be written, and the log says so
        - needs no audit log
        - can be confirmed until the last moment before the day, and a while after it was shown
        - is not confirmed at the first moment of the day, which is the run’s
    - a tenant whose deletion the platform holds
        - a suspended one is deleted, and its record says the suspension blocked the export
        - one that was suspended after its end is recorded as blocked as well
        - ${what} is deleted, and the run carries it out
    - a tenant that cannot be deleted by hand
        - ${state.what}: ${state.body.code}, before anything else is judged
        - where the application does not say what it keeps: 503, nothing begun
    - what changed since the preview
        - ${what}: refused with the preview as it stands, which then begins it
        - not the time, nor the order the application lists its lines in
        - a confirmation that names ${JSON.stringify(previewDigest)} as its preview
        - the preview of another tenant begins nothing, for either
    - what changes while the application still answers
        - ${what}: refused with the preview as it stands
        - ${what}: ${code}
    - a confirmation that cannot be written
        - begins nothing and audits nothing, and the next one begins it
        - where nothing keeps the reasons: a sentence, never that no end is recorded
        - for the tenant ${JSON.stringify(id)}: refused before anything is read
- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - what an operator gives a cancellation
        - passes with a reason, and with corrections and an address beside it
        - with ${why} is left to the cancellation, which settles it
        - leaves the length of a correction to the cancellation, which settles it
        - with ${why} is refused
        - keeps the lines through a pipe that strips what no decorator names
    - a cancellation settles what it is given before anything else
        - the reason and the address trimmed, as the preview shows and the cancellation records them
        - an address of blanks as none given
        - refuses a reason ${why}, drawing no number
        - takes a reason of exactly the longest length
        - takes an address of exactly the longest length
        - refuses an address ${why}
        - each correction as the subscriber’s record holds that detail
        - takes a correction of exactly the longest length
        - takes a tax identifier at its own bound and refuses one a character over it, as the
          command line gives it
        - takes a line of the address at its own bound, though the legal name may be longer
        - refuses ${why}
        - refuses a line of the address a character over its own bound, as the command line gives it
    - the cancellation route
        - writes the cancellation and records it under the operator, the address not named
        - records each line it moved, from what to what, in the invoice’s currency
        - of an invoice there is not is refused as none, and nothing is recorded
- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - who deletes a tenant through the administration
        - ${on.name}: ${who} is refused both, with a valid code too, and is not told whether there
          is such a tenant
        - ${on.name}: an operator ${how} looks and does not delete, and is not told whether there is
          such a tenant
        - ${on.name}: the operator with a valid code deletes it
        - everything is read across the tenants, outside the policy that keeps them apart
    - which tenant is deleted
        - one the application does not have is answered as not found by both, and nothing more is
          read
        - ${what}: both say why, ${refusal.code}
        - one deleted since is not found, as the application has it no longer
        - one whose subscriber was joined into another since is looked at again, and its record is
          kept with that one
        - another tenant’s preview or name confirms nothing
    - what reaches the deletion of a request
        - ${here}: a body that confirms nothing is refused with the preview to confirm, never as a
          failure
        - ${here}: a field that holds no text is refused as a missing one, by the deletion’s own
          code
        - ${here}: what is given arrives as it was written, and a field nobody asked for changes
          nothing
        - ${on.name}: the preview asks for nothing, and a body beside it changes nothing
    - where the administration offers to delete a tenant
        - with the tenants and their billing, its manifest announces it beside where a deletion
          stands
        - without ${without}, there is neither the offer nor a route
        - every entry a deletion writes to the audit log has a sentence in the manifest
- `packages/nest/tests/an-operator-is-shown-a-deletion-before-beginning-it.test.js`
    - what the operator is shown before the deletion day
        - the tenant, its day, its export, what it keeps and the reasons that can be given
        - nobody who took the export is named
        - only downloads of the export offered for this end are shown
        - looking writes nothing and asks no store
        - a field the application added to the tenant or to a line is not passed on
        - a contract that ended with the subscription refuses nothing
        - it is all read inside the bypass
    - what the platform holds is shown and refuses nothing
        - ${what} can be deleted, and is shown as held
    - why a tenant cannot be deleted by hand
        - ${state.what}: ${state.body.code}, with no fingerprint to confirm
        - until the last moment before the day, in the installation’s zone, it can
    - what nobody can be shown
        - the tenant ${JSON.stringify(id)}: refused before anything is read
        - where nothing keeps the reasons: a sentence, never that no end is recorded
- `packages/nest/tests/an-operator-joins-a-returning-customer.test.js`
    - a join is refused
        - without a reason, before anything about the subscribers is asked
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the application's stores a tenant is erased from, which the ends cannot start without
        - the operator’s own deletion reads the application’s stores, begins in a transaction of the
          runner the run begins through, and is audited
- `packages/ui-vue/tests/an-operator-cancels-an-invoice.test.js`
    - the request what the operator entered makes
        - with nothing but a reason: the reason trimmed, no corrections, no address
        - each text trimmed, a detail typed as nothing left as it was, one taken over as none kept
- `packages/ui-vue/tests/an-operator-deletes-a-tenant.test.js`
    - what the operator reads before confirming
        - before its day: what happens, the announced day, the export taken, nothing to keep
        - before its day, with what would hold it then: each reason, and no word of a next run
        - past its day: that it has come, what holds it now, and since when and by what it was first
          held
        - past its day, where only whether it is a pilot is not known: no hold was found
        - what is not charged yet, ${what}, is said before it is lost
        - what is not charged yet comes before the export never taken
        - an export never taken is a warning, with the suspension that kept it
        - an export taken all the same names the suspension among the facts, and warns of nothing
        - an export never offered is said, and not as one the tenant did not take
        - what the tenant has to keep, line by line, in the language of the reader or in English
        - in German, all of it in German
        - every kind of reason has a label of its own in both languages
    - what the operator gives
        - begins with no kind chosen and no reason
        - where several kinds are possible none is chosen, and where one is it is that
        - the kind chosen stays chosen as long as it is offered, and is none once it is not
        - nothing is chosen without a preview, nor of one that is refused
        - the request carries the preview, the name, the kind and the reason, each as it was given
        - ${what}: ${made ? 'a request' : 'none'}
        - a reason that cannot be kept is refused at its field with the sentence of the server’s
          code
        - a reason not written yet is no mistake to point at
    - the tenants descriptor
        - asks for the preview of the tenant, its slug escaped, without the second factor
    - deleting the tenant
        - asks for the second factor, sends what was shown and given, says so and reads the page
          again
        - a held tenant the same way, for the reason that its day has come
        - asks for nothing with ${what}
        - without the second factor nothing is sent, and everything typed is still there
        - a wrong code is asked for again, and the same request goes with the next one
        - an operator without a second factor reads why, and the question stays
        - what changed since is shown in place of it, and the kind and the reason stay
        - a kind of reason that is gone from what stands now is not confirmed
        - a tenant that cannot be deleted any more says why in place of the form, and what was typed
          waits
        - ${what}: the failure is said, and everything stays as it was
        - a notice that cannot be shown does not turn a deletion begun into a failed one
- `packages/ui-vue/tests/app-served-resources.test.js`
    - the operations the platform ships but does not serve
        - users.resetPassword posts the audit reason
        - users.deactivate posts the audit reason
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - an invoice cancelled from the subscriber’s record
        - previews what the reason and the corrections would write, the record’s values offered
- `packages/ui-vue/tests/component/an-operator-deletes-a-tenant.test.ts`
    - what the dialog shows before it asks
        - while the preview is read it says so, and offers nothing to confirm
        - first what happens and what the tenant has not fetched, then the questions
        - an amount that is not charged yet, in its own currency, before the questions
        - of a held tenant: what holds it, and that the day has come
        - a preview that cannot be read is said, and read again on request
        - a tenant that cannot be deleted by hand now: the sentence, and no form
        - in German, all of it in German
    - what the operator gives
        - the kinds the preview offers and no others, none of them chosen
        - the only kind there is stands chosen
        - each of the three is needed: the kind, the reason and the name
        - the reason is counted as it is kept, and a longer one is not cut but said
        - every field says what it is and what to mind to whoever cannot see it
        - the first thing focused is the dialog, not the field at its end
    - confirming
        - asks for the second factor, sends what was shown and given, and the page says it has begun
        - afterwards focus is at the deletion, whose button is gone
        - a button that goes while it has focus hands it to the deletion
        - stepping back from the second factor leaves everything typed as it was
        - what changed since is shown in its place and said so; kind, reason and name stay
        - a tenant renamed meanwhile has its new name typed, and nothing else again
        - a tenant that cannot be deleted any more: the sentence in place of the form
        - %s: the sentence is there, and so is the form as it was
- `packages/ui-vue/tests/component/an-operator-gives-a-reason-to-reset-or-deactivate.test.ts`
    - a password reset and a deactivation from the users page
        - ${label}: the reason is asked for with the confirmation
        - ${label}: confirmed with ${what} as the reason, nothing is sent, and the operator is told
          why
        - ${label}: confirmed with a reason, it goes to the application with the request
    - the platform's own dialog asks for the reason
        - ${label}: cannot be confirmed with nothing or only blanks, by button or by Enter
        - ${label}: once a reason is written, confirming sends it
        - a reason counts as written with anything but blanks in it

<!-- END proof -->

### SC-ADM-061 — The operator deletes a tenant held past its day with the safeguards of an early deletion

🔵 _(Superseded on 2026-12-26 by `SC-ADM-075`.)_ 🔒 A tenant whose deletion day has come and that only
the platform holds (`SC-PRIV-030`) — it is a pilot or suspended, or whether it is a pilot is not
known — is deleted by the operator from its page or the command line, with the second factor, its
name typed and the kind and text of a reason, confirmed against the announced day (`SC-ADM-019`,
`SC-ADM-020`). That the deletion was due is a kind of reason of its own, taken from that day on and
refused before it, where a deletion is for a legal reason. Any other hold — the installation's mark
(`SC-PRIV-021`), a missing subscriber, a contract running past the end (`SC-PRIV-026`) — refuses it
with its own code: its cause is the operator's to resolve. A tenant that nothing holds is refused as
well, because the next run deletes it. The deletion record says that the deletion was held, from
when and by what (`SC-PRIV-029`); where it was only not known whether the tenant is a pilot, no hold
was found, and the operator's reason stands alone.

_Source:_ #339 (decided 2026-11-24 and 2026-11-25)

### SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion

🟢 🔒 A tenant whose deletion day has come and that only the platform holds — it is a pilot or
suspended, or whether it is a pilot is not known (`SC-PRIV-030`), or a change of its plan is due and
not made or its account cannot be read (`SC-PRIV-035`) — is deleted by the operator from its page or
the command line, with the second factor, its name typed and the kind and text of a reason,
confirmed against the announced day (`SC-ADM-019`, `SC-ADM-020`). That the deletion was due is a
kind of reason of its own, taken from that day on and refused before it, where a deletion is for a
legal reason. Any other hold — the installation's mark (`SC-PRIV-021`), a missing subscriber, a
contract running past the end (`SC-PRIV-026`) — refuses it with its own code: its cause is the
operator's to resolve. A tenant that nothing holds is refused as well, because the next run deletes
it. The deletion record says that the deletion was held, from when and by what (`SC-PRIV-029`);
where it was only not known whether the tenant is a pilot, or what it owes, no hold was found, and
the operator's reason stands alone. Where the change of its plan was not made, what is not charged
since the date of that change is lost with the tenant, and where its account cannot be read,
whatever it owes; the operator is told so before they confirm.

_Source:_ #339 (decided 2026-11-24, 2026-11-25 and 2026-12-26)

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/tenants-commands-as-typed.test.js`
    - tenants delete-now, typed into a shell
        - shown first, then confirmed with the code of the operator: the deletion begins
- `packages/cli/tests/tenants-delete-now-cli-flow.test.js`
    - deleting a tenant from the command line
        - before its day: the tenant is closed, and the audit log has the one entry of the service
        - held past its day: the deletion the run left goes on
- `packages/core/tests/an-operator-deletes-a-tenant.test.js`
    - from its day on, the operator deletes only what the platform holds
        - ${name}: from the first moment of the day, and as long as that holds
        - ${name}, held by ${refusal} as well, is refused for that
        - ${refusal} alone refuses it by its own name, not as one the run takes
    - where several conditions fail, the first the rule asks is the answer
        - ${refusal}, before the day and after it
    - a page asks the rule of where the deletion stands, and is answered as the server is
        - ${what}, ${end ? 'with' : 'without'} a recorded end: in every state and at every moment
    - that the deletion was due is a reason only from its day on
        - it is one of five kinds of reason
        - refused up to the last moment before the day, taken from its first
        - ${category} holds before the day and after it
- `packages/nest/tests/a-deletion-waits-for-a-plan-change-that-is-due.test.js`
    - an account that cannot be read when the deletion day comes
        - is what the page names, and the operator may delete the tenant past it
- `packages/nest/tests/an-operator-deletes-a-held-tenant-past-its-day.test.js`
    - what the operator is shown of a tenant held past its day
        - ${what}: can be deleted from the first moment of the day, as due or for a legal reason
        - ${what}: since when a run had found it held, and by what
        - a pilot before its day has been held by nothing yet
        - a pilot suspended since: both hold it, and the first finding stays
        - one nothing holds any more is the run’s: no fingerprint, the application asked nothing,
          what had held it still said
    - a held tenant the operator deletes past its day
        - ${what}: its record says since when a run had found it held and by what, and why the
          operator let it go on
        - ${what}: where no run had found it, its record says it was held from the confirmation on
        - ${what}: the next run erases and closes it while that still holds, and nothing kept names
          who confirmed it
        - found held as a pilot, though nobody can tell any more whether it is one: the finding
          stands
        - found held as a pilot and suspended by now: the record keeps the finding, the audit log
          what held it then
        - what held it past the day of an earlier end is not said of the one that decides
        - the kind of reason ${category} is taken
        - a suspended one is closed for everybody from then on, the operator acting as it included
    - the audit log of a held tenant the operator deletes
        - ${what}: says once it began who let it go, due on which day, held by what, never the
          reason
        - before its day a pilot is brought forward, not released: nothing had held it yet
        - before its day a tenant whose change of plan is due is brought forward for a legal reason
        - where it cannot be written, the deletion stands and the server log says which entry is
          missing
    - a pilot past its day that something else holds as well
        - a change of plan that is due does not refuse it, and a contract running past the end does
          all the same
        - ${what}: ${body.code}, and nothing is written
    - what held the tenant falls after the operator looked
        - ${what} ${moment.when}: nothing begins here, and the next run deletes it as its own
        - ${what} after a run had found it: the run’s record says what had held it, and names no
          operator
    - what holds the tenant changes after the operator looked
        - ${what} ${moment.when}: refused with the preview as it stands, which then begins it
        - the day came since: what was shown as early is due now, and is confirmed as that
        - a confirmation that cannot be written begins nothing and audits nothing, and the next one
          begins it
- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - what is read of a deletion the operator began
        - held past its day: the same routes, which say since when and on which day it was found
          held
- `packages/ui-vue/tests/an-operator-deletes-a-tenant.test.js`
    - where the deletion of a tenant is offered
        - ${what}: ${offer ?? 'not offered'}
    - deleting the tenant
        - asks for the second factor, sends what was shown and given, says so and reads the page
          again
        - a held tenant the same way, for the reason that its day has come
        - asks for nothing with ${what}
        - without the second factor nothing is sent, and everything typed is still there
        - a wrong code is asked for again, and the same request goes with the next one
        - an operator without a second factor reads why, and the question stays
        - what changed since is shown in place of it, and the kind and the reason stay
        - a kind of reason that is gone from what stands now is not confirmed
        - a tenant that cannot be deleted any more says why in place of the form, and what was typed
          waits
        - ${what}: the failure is said, and everything stays as it was
        - a notice that cannot be shown does not turn a deletion begun into a failed one
- `packages/ui-vue/tests/component/an-operator-deletes-a-tenant.test.ts`
    - the button at the tenant’s deletion
        - %s it is there
        - %s there is none
        - a pilot with a contract ahead: no button, and each reason says what to do
        - a tenant no end decides a deletion for has no such section
    - confirming
        - asks for the second factor, sends what was shown and given, and the page says it has begun
        - afterwards focus is at the deletion, whose button is gone
        - a button that goes while it has focus hands it to the deletion
        - stepping back from the second factor leaves everything typed as it was
        - what changed since is shown in its place and said so; kind, reason and name stay
        - a tenant renamed meanwhile has its new name typed, and nothing else again
        - a tenant that cannot be deleted any more: the sentence in place of the form
        - %s: the sentence is there, and so is the form as it was
- `packages/ui-vue/tests/where-a-deletion-stands-is-worded.test.js`
    - where a deletion stands, by state
        - begun by the operator › and reached by no run yet: that the next run erases the data
        - begun by the operator › and reached by a run: how far it got, as any other
        - begun by the operator › and failed before any store was counted: how far it got, and the
          failure
        - begun by the operator › begun by its day and not counted yet: how far it got, not the
          operator
    - every reason that holds a deletion, with what it names
        - a pilot, a suspension, and that a pilot cannot be told say from the day on what the next
          run does once they are gone
        - a change of plan that is due says what the deletion would lose, where to read why it
          fails, and what the next run does once it is made
- `examples/notesapp/tests/integration/an-operator-deletes-a-tenant-from-the-command-line.integration.test.mjs`
    - the operator of the notes app at its command line, on PostgreSQL
        - deletes a tenant before its day: shown first, then with the code, and never without it

<!-- END proof -->

### SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet

🔵 _(Superseded on 2026-12-29 by `SC-ADM-079`.)_ 💰 The operator deletes a tenant without its account
being charged first (`SC-PRIV-033`), and once its subscription is erased nothing can be charged from
it any more. So the preview, on the tenant's page and at the command line, names what its account
comes to at that moment and nobody has charged yet: one net sum for each currency, taken from the
charges the next charging of that account would write. It says that the deletion loses that amount,
and that it is only charged where the account is charged before the deletion. What is owed to the
tenant is said as a credit. Where nothing is open, and where the installation keeps no accounts,
nothing is said.

Where the application's renewal is behind, that charging passes over the periods it has not opened,
though the deletion loses them too. What they come to is named as a second amount, taken from the
same charges once the renewal has caught up, with the words that a deletion by hand loses it and the
automatic one charges it first (`SC-PRIV-033`).

While a change of the plan is due and not made, nothing is charged from its date on: the amount is
what is open for the time before it, and is named so. It holds the periods no renewal opened, since
up to that date the charging does not wait for one. That more is lost is said beside it: by the
hold, or, where it is not known whether the subscription is a pilot and so the hold is not named, in
a sentence of its own. Where the account cannot be read, no amount is named; the hold says that
nobody knows it.

Where it stops: where a contract still misses something that the next charging writes first, that
charging can come to more or less than the amounts named. It writes it only while the subscription
runs or a change of its plan is due; after the end an add-on in no contract is lost without being
named. In neither amount is a period no renewal opens any more, such as the time before an end that
was made at once after the period on the row was over (`SC-PRIC-153`), since nothing would charge it
without the deletion either, nor one of the plan from the date of a retirement's move that was not
made (`SC-PRIV-033`), nor one of an add-on from that date where the contract has run out since while
the subscription ran on (`SC-PRIC-154`).

The amounts are part of what the operator confirms (`SC-UI-017`): where one of them is another by
then, the confirmation is refused with the preview as it stands.

_Source:_ #339 (decided 2026-12-27)

### SC-ADM-079 — Before a deletion by hand the operator reads how much is not charged yet

🔵 _(Superseded on 2026-12-29 by `SC-ADM-080`.)_ 💰 The operator deletes a tenant without its account
being charged first (`SC-PRIV-034`), and once its subscription is erased nothing can be charged from
it any more. So the preview, on the tenant's page and at the command line, names what its account
comes to at that moment and nobody has charged yet: one net sum for each currency, taken from the
charges the next charging of that account would write. It says that the deletion loses that amount,
and that it is only charged where the account is charged before the deletion. What is owed to the
tenant is said as a credit. Where nothing is open, and where the installation keeps no accounts,
nothing is said.

Where the application's renewal is behind, that charging passes over the periods it has not opened,
though the deletion loses them too. What they come to is named as a second amount, taken from the
same charges once the renewal has caught up, with the words that a deletion by hand loses it and the
automatic one charges it first (`SC-PRIV-034`).

While a change of the plan is due and not made, nothing is charged from its date on: the amount is
what is open for the time before it, and is named so. It holds the periods no renewal opened, since
up to that date the charging does not wait for one. That more is lost is said beside it: by the
hold, or, where it is not known whether the subscription is a pilot and so the hold is not named, in
a sentence of its own. Where the account cannot be read, no amount is named; the hold says that
nobody knows it.

Where it stops: where a contract still misses something that the next charging writes first, that
charging can come to more or less than the amounts named. It writes it only while the subscription
runs or a change of its plan is due; after the end an add-on in no contract is lost without being
named. In neither amount is a period no renewal opens any more, such as the time before an end that
was made at once after the period on the row was over (`SC-PRIC-153`), since nothing would charge it
without the deletion either, nor one from the date of a retirement's move that was not made, of the
plan or an add-on, where the contract has run out since while the subscription ran on
(`SC-PRIC-154`). Any other from that date is named, at the price the automatic deletion charges it
(`SC-PRIC-156`).

The amounts are part of what the operator confirms (`SC-UI-017`): where one of them is another by
then, the confirmation is refused with the preview as it stands.

_Source:_ #339 (decided 2026-12-27 and 2026-12-28)

### SC-ADM-080 — Before a deletion by hand the operator reads how much is not charged yet

🟢 💰 The operator deletes a tenant without its account being charged first (`SC-PRIV-035`), and once
its subscription is erased nothing can be charged from it any more. So the preview, on the tenant's
page and at the command line, names what its account comes to at that moment and nobody has charged
yet: one net sum for each currency, taken from the charges the next charging of that account would
write. It says that the deletion loses that amount, and that it is only charged where the account is
charged before the deletion. What is owed to the tenant is said as a credit. Where nothing is open,
and where the installation keeps no accounts, nothing is said.

Where the application's renewal is behind, that charging passes over the periods it has not opened,
though the deletion loses them too. What they come to is named as a second amount, taken from the
same charges once the renewal has caught up, with the words that a deletion by hand loses it and the
automatic one charges it first (`SC-PRIV-035`).

While a change of the plan is due and not made, nothing is charged from its date on: the amount is
what is open for the time before it, and is named so. It holds the periods no renewal opened, since
up to that date the charging does not wait for one. That more is lost is said beside it: by the
hold, or, where it is not known whether the subscription is a pilot and so the hold is not named, in
a sentence of its own. Where the account cannot be read, no amount is named; the hold says that
nobody knows it.

Where it stops: where a contract still misses something that the next charging writes first, that
charging can come to more or less than the amounts named. It writes it only while the subscription
runs or a change of its plan is due; after the end an add-on in no contract is lost without being
named. The contract an activation still owes it writes after the end too (`SC-CHG-057`): what that
time costs is not named either, and a deletion by hand loses it. In neither amount is a period no
renewal opens any more, such as the time before an end that was made at once after the period on the
row was over (`SC-PRIC-153`), since nothing would charge it without the deletion either, nor one
from the date of a retirement's move that was not made, of the plan or an add-on, where the contract
has run out since while the subscription ran on (`SC-PRIC-154`). Any other from that date is named,
at the price the automatic deletion charges it (`SC-PRIC-156`).

The amounts are part of what the operator confirms (`SC-UI-017`): where one of them is another by
then, the confirmation is refused with the preview as it stands.

_Source:_ #339 (decided 2026-12-27, 2026-12-28 and 2026-12-29)

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/tenants-delete-now-cli-flow.test.js`
    - looking at a deletion before it is begun
        - of a tenant of which nothing is open says nothing of it
- `packages/nest/tests/an-end-leaves-the-contract-of-the-activation-to-be-written.test.js`
    - the deletion of the tenant
        - looking at what is not charged yet names none of those days and writes nothing
- `packages/nest/tests/the-time-since-a-retirements-date-is-charged-where-no-move-came.test.js`
    - a change of the tenant’s own is due before the move, and a run still makes it
        - the operator reads no credit from the date once the subscription is over, and none is
          booked
- `packages/nest/tests/what-a-deletion-by-hand-leaves-uncharged-is-said.test.js`
    - what is not charged yet of a tenant the operator deletes by hand
        - ${what}: ${JSON.stringify(open)}, which is what a charge then writes
        - while a change of plan is due and not made: what is open up to its date, beside the hold
        - where the account cannot be read, no amount is claimed: null beside the hold that says so
        - where the installation keeps no accounts, nothing
        - charges and credits that come to nothing in a currency say nothing of it
        - is not in the preview of a tenant that cannot be deleted by hand: nothing is lost
    - what the renewal has not opened yet is said as well, with its amount
        - ${what}: ${JSON.stringify([open, awaitingRenewal])}, which is what the renewal then
          charges
        - before a change of plan that is due: with what is open, since a charge waits for no
          renewal there
    - an amount that ends at a change of plan says so, whatever holds the deletion
        - ${what}: the hold does not name the change, the amount does
        - a tenant that never had a contract is charged nothing before or after it
    - the operator confirms the amount they were shown
        - ${what}: refused with the preview as it stands, which then begins it
        - and with the same amount it begins, charging nothing first or afterwards
- `packages/ui-vue/tests/an-operator-deletes-a-tenant.test.js`
    - what the operator reads before confirming
        - what is not charged yet comes before the export never taken
- `packages/ui-vue/tests/component/an-operator-deletes-a-tenant.test.ts`
    - what the dialog shows before it asks
        - an amount that is not charged yet, in its own currency, before the questions

<!-- END proof -->

### SC-ADM-021 — An operator finds everything about a subscriber in one record

🟢 🔒 Master data, its live tenant and the ones it had before,
contracts with their history, invoices, payments, open items and the deletion record. The
contract dossier planned in #43 is part of this record rather than a second place to look.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/an-operator-finds-a-subscriber.test.ts`
    - the list of subscribers
        - names each subscriber, leads into its record, and says which tenant it is live for
        - asks again for what the operator types, and for those without a tenant
        - marks a subscriber joined into another with the one it was joined into
        - with nobody matching, says so
        - offers the next page where there is one, and reads it after the last subscriber
        - a list that fails to load says so
    - the head of a subscriber's record
        - names the subscriber, its master data with its invoice email, and its live tenant
        - names a tenant whose link was closed, from when until when
        - warns where the application no longer has a tenant whose link is still open
        - says so where the subscriber is linked to no tenant
        - a record that fails to load says so, and shows none of its sections
- `packages/ui-vue/tests/component/subscriber-record-shows-its-deletions.test.ts`
    - the subscriber's record shows its tenants' deletions
        - a tenant the application no longer has, named by its id, with all that is recorded of its
          deletion
        - a deletion just begun says what is not there yet
        - a deletion halted for a lost commercial record marks the part that fell
        - a deletion still to come shows where it stands, and no record yet
        - two tenants, each with its own deletion, in the order the server gives them
        - a subscriber with no deletion says so
        - a read that fails says so, and asks again on retry
        - a subscriber the platform does not have shows nothing to delete
        - without the capability, nothing is asked and no section is shown
- `packages/ui-vue/tests/component/subscriber-record-shows-what-it-still-keeps.test.ts`
    - the subscriber’s record shows what the subscriber still keeps
        - a subscriber kept by its claims: the invoice with what it owes, and the last day of a
          payment’s period
        - a subscriber that was reduced: when, what it lost, and the record of it
        - a reduction held by the installation’s mark says what holds it
        - a reduction under way says since when, what is left at the gateway, and what failed last
        - a subscriber with a live tenant and no reduction recorded has no such section
        - a subscriber that came back shows the reduction abandoned for it, and no state
        - where the platform does not serve the deletions, nothing is asked and no section is shown
        - a read that fails says so in the section, and reads again on request
- `packages/ui-vue/tests/subscriber-record-resource.test.js`
    - subscribersResource.record
        - asks for the subscriber's record by its id, escaped
        - an answer with no body is an error

<!-- END proof -->

### SC-ADM-022 — An operator lists every invoice with totals per period and tax rate, and exports it

🔵 _(Superseded on 2026-10-26 by `SC-ADM-043`.)_ 💰 The register is ordered by issue date,
cancellation and replacement invoices included, and an invoice still awaiting its document
(`SC-PRIC-033`) is listed as such, so no number in the range stands without an explanation. Its
export is machine-readable: each line with its tax treatment and rate (`SC-PRIC-038`), the payments
and reversals against each invoice, the cancellation and replacement each names, and each document's
checksum (`SC-AUD-019`). Every export names the moment it is as of, and every payment, reversal,
cancellation and replacement in it carries the moment it was recorded. The same period as of the
same moment gives the same rows every time it is taken, so a hand-over to a tax advisor can be
repeated and compared; as of a later moment, the export shows what was recorded since, such as a
payment confirmed or an invoice cancelled after a period ended, rather than silently changing a row.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-ADM-023 — An operator can list open items, and every contract including former subscribers'

🔵 _(Superseded on 2026-10-26 by `SC-ADM-045`.)_ 💰 A contract register that forgets a subscriber
once its tenant is gone answers the one question it exists for wrongly.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-ADM-024 — A suspended tenant's users cannot act, and a read-only tenant cannot write

🔵 _(Superseded on 2026-11-09 by `SC-ADM-052`.)_ 🔒 SaaSiCat decides the state, and records it with
every reason that holds, such as an ended subscription (`SC-CANC-020`), an invoice unpaid on its due
date (`SC-PRIC-104`), a suspension or a deletion under way; the strictest of them applies, a
deletion under way before a suspension and a suspension before read-only, and ending one reason
lifts only that one. The application checks it on every request through a port, sign-in included, so
a session that was already open when the state changed is held to it on its next request; SaaSiCat
does the same on the routes it protects. A state that is recorded and not enforced is a switch that
looks like protection. The operator acting as the tenant (`SC-ADM-005`) is not one of its users and
is not held to the state, except once the tenant is being deleted (`SC-PRIV-018`), so support and an
export stay possible on a suspended tenant; that access requires the second factor and is recorded.
Read-only stops at one write: while one of the subscriber's invoices is open, a user of the tenant
holding the billing permission (`SC-UI-023`) can still replace the payment method (`SC-PRIC-030`),
because the claim outlives the subscription (`SC-PRIV-013`) and nobody else can enter a means of
payment for it. A suspended tenant has no such exception, and lifting a suspension is the operator's
(`SC-ADM-005`). Once the tenant is deleted nobody is left to act in it, so an invoice still open is
settled through a payment page of the gateway that the operator sends to the contact address
`SC-PRIV-013` keeps, where the subscriber can pay it with a new payment method and needs no tenant.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-ADM-052 — A suspended tenant cannot act, and a read-only one writes nothing but a payment

🔵 _(Superseded on 2026-11-12 by `SC-ADM-055`.)_ 🔒 SaaSiCat decides the state, and records it with
every reason that holds, such as an ended subscription (`SC-CANC-027`), an invoice unpaid on its due
date (`SC-PRIC-104`), a suspension or a deletion under way; the strictest of them applies, a
deletion under way before a suspension and a suspension before read-only, and ending one reason
lifts only that one. The application checks it on every request through a port, sign-in included, so
a session that was already open when the state changed is held to it on its next request; SaaSiCat
does the same on the routes it protects. A state that is recorded and not enforced is a switch that
looks like protection. The operator acting as the tenant (`SC-ADM-005`) is not one of its users and
is not held to the state, except once the tenant is being deleted (`SC-PRIV-018`), so support and an
export stay possible on a suspended tenant; that access requires the second factor and is recorded.
Read-only stops at one kind of write, starting a payment: while one of the subscriber's invoices is
open, a user of the tenant holding the billing permission (`SC-UI-023`) can still pay it now
(`SC-PRIC-100`) and replace the payment method (`SC-PRIC-030`), because the claim outlives the
subscription (`SC-PRIV-013`) and nobody else can pay it. A suspended tenant has no such exception,
and lifting a suspension is the operator's (`SC-ADM-005`). Once the tenant is deleted nobody is left
to act in it, so an invoice still open is settled through a payment page of the gateway that the
operator sends to the contact address `SC-PRIV-013` keeps, where the subscriber can pay it with a
new payment method and needs no tenant.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #337

### SC-ADM-055 — A suspended tenant cannot act, and a read-only one writes only to pay or to leave

🔵 _(Superseded on 2026-11-24 by `SC-ADM-060`.)_ 🔒 SaaSiCat decides the state, and records it with
every reason that holds, such as an ended subscription (`SC-CANC-027`), an invoice unpaid on its due
date (`SC-PRIC-104`), a suspension or a deletion under way; the strictest of them applies, a
deletion under way before a suspension and a suspension before read-only, and ending one reason
lifts only that one. The application checks it on every request through a port, sign-in included, so
a session that was already open when the state changed is held to it on its next request; SaaSiCat
does the same on the routes it protects. A state that is recorded and not enforced is a switch that
looks like protection. The operator acting as the tenant (`SC-ADM-005`) is not one of its users and
is not held to the state, except once the tenant is being deleted (`SC-PRIV-018`), so support and an
export stay possible on a suspended tenant; that access requires the second factor and is recorded.
Read-only stops at two kinds of write. One is starting a payment: while one of the subscriber's
invoices is open, a user of the tenant holding the billing permission (`SC-UI-023`) can still pay it
now (`SC-PRIC-100`) and replace the payment method (`SC-PRIC-030`), because the claim outlives the
subscription (`SC-PRIV-013`) and nobody else can pay it. The other is leaving: the tenant's
administrator can still declare the cancellation of its subscription (`SC-CANC-001`), cancel an
add-on (`SC-BUN-063`), and end either at once while a feature it holds is withdrawn (`SC-CANC-024`,
`SC-BUN-062`), because a tenant is never told it may not leave and refusing would bill it for a
period it does not want; whatever it owes stays owed, and it stays read-only for as long as its
reason holds. Nothing else is let through: reinstating an add-on, booking one or changing the plan
stays refused. A suspended tenant has neither exception, and lifting a suspension is the operator's
(`SC-ADM-005`). Once the tenant is deleted nobody is left to act in it, so an invoice still open is
settled through a payment page of the gateway that the operator sends to the contact address
`SC-PRIV-013` keeps, where the subscriber can pay it with a new payment method and needs no tenant.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #337

(decided 2026-11-12)

### SC-ADM-060 — A suspended tenant cannot act; a read-only one writes only to pay, leave or return

🔵 _(Superseded on 2026-12-14 by `SC-ADM-062`.)_ 🔒 SaaSiCat decides the state, and records it with
every reason that holds, such as an ended subscription (`SC-CANC-027`), an invoice unpaid on its due
date (`SC-PRIC-104`), a suspension or a deletion under way; the strictest of them applies, a
deletion under way before a suspension and a suspension before read-only, and ending one reason
lifts only that one. The application checks it on every request through a port, sign-in included, so
a session that was already open when the state changed is held to it on its next request; SaaSiCat
does the same on the routes it protects. A state that is recorded and not enforced is a switch that
looks like protection. The operator acting as the tenant (`SC-ADM-005`) is not one of its users and
is not held to the state, except once the tenant is being deleted (`SC-PRIV-018`), so support and an
export stay possible on a suspended tenant; that access requires the second factor and is recorded.
Read-only stops at three kinds of write. One is starting a payment: while one of the subscriber's
invoices is open, a user of the tenant holding the billing permission (`SC-UI-023`) can still pay it
now (`SC-PRIC-100`) and replace the payment method (`SC-PRIC-030`), because the claim outlives the
subscription (`SC-PRIV-032`) and nobody else can pay it. The second is leaving: the tenant's
administrator can still declare the cancellation of its subscription (`SC-CANC-001`), cancel an
add-on (`SC-BUN-073`), and end either at once while a feature it holds is withdrawn (`SC-CANC-024`,
`SC-BUN-062`), because a tenant is never told it may not leave and refusing would bill it for a
period it does not want; whatever it owes stays owed, and it stays read-only for as long as its
reason holds. The third is coming back: until the deletion day of its end, and while its deletion
has not begun, the tenant's administrator can enter a payment method and take out a new subscription
(`SC-CANC-034`), because a tenant that wants to stay is not held to leaving. Nothing else is let
through: reinstating an add-on, booking one or changing the plan stays refused. A suspended tenant
has none of the three, and lifting a suspension is the operator's (`SC-ADM-005`). Once the tenant is
deleted nobody is left to act in it, so an invoice still open is settled through a payment page of
the gateway that the operator sends to the contact address `SC-PRIV-032` keeps, where the subscriber
can pay it with a new payment method and needs no tenant.

_Source:_ #276 · #339 (decided 2026-11-17) · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-ADM-062 — A suspended tenant cannot act; a read-only one writes only to pay, leave or return

🟢 🔒 SaaSiCat decides the state, and records it with every reason
that holds, such as an ended subscription (`SC-CANC-027`), an invoice unpaid on its due date
(`SC-PRIC-104`), a suspension or a deletion under way; the strictest of them applies, a deletion
under way before a suspension and a suspension before read-only, and ending one reason lifts only
that one. The application checks it on every request through a port, sign-in included, so a session
that was already open when the state changed is held to it on its next request; SaaSiCat does the
same on the routes it protects. A state that is recorded and not enforced is a switch that looks
like protection. The operator acting as the tenant (`SC-ADM-005`) is not one of its users and is not
held to the state, except once the tenant is being deleted (`SC-PRIV-018`), so support and an export
stay possible on a suspended tenant; that access requires the second factor and is recorded.
Read-only stops at three kinds of write. One is starting a payment: while one of the subscriber's
invoices is open, a user of the tenant holding the billing permission (`SC-UI-023`) can still pay it
now (`SC-PRIC-128`) and replace the payment method (`SC-PRIC-030`), because the claim outlives the
subscription (`SC-PRIV-032`) and nobody else can pay it. The second is leaving: the tenant's
administrator can still declare the cancellation of its subscription (`SC-CANC-001`), cancel an
add-on (`SC-BUN-103`), and end either at once while a feature it holds is withdrawn (`SC-CANC-024`,
`SC-BUN-062`), because a tenant is never told it may not leave and refusing would bill it for a
period it does not want; whatever it owes stays owed, and it stays read-only for as long as its
reason holds. The third is coming back: until the deletion day of its end, or after it as a pilot
whose deletion the platform holds (`SC-PRIV-030`), and while its deletion has not begun, the
tenant's administrator can enter a payment method and take out a new subscription (`SC-CANC-039`),
because a tenant that wants to stay is not held to leaving. Nothing else is let through: reinstating
an add-on, booking one or changing the plan stays refused. A suspended tenant has none of the three,
and lifting a suspension is the operator's (`SC-ADM-005`). Once the tenant is deleted nobody is left
to act in it, so an invoice still open is settled through a payment page of the gateway that the
operator sends to the contact address `SC-PRIV-032` keeps, where the subscriber can pay it with a
new payment method and needs no tenant.

_Source:_ #276 · #339 (decided 2026-11-17, 2026-11-25 and 2026-12-14) · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-tenant-is-held-back-by-its-strictest-reason.test.js`
    - the strictest open reason decides the state
        - no reason leaves the tenant open
        - each reason on its own puts the tenant where it belongs
        - a deletion before a suspension, a suspension before read-only
        - lifting one reason lifts only that one
    - a request writes by its method, unless its route says otherwise
        - GET, HEAD and OPTIONS read, in any case
        - every other method writes
        - a mark wins over the method, both ways
        - replacing the payment method is a write, whatever the method
        - leaving is a write, whatever the method
        - coming back is a write, whatever the method
        - reading the tenant's own state is a read, whatever the method
    - who is refused, and for what
        - an open tenant is refused nothing
        - read-only refuses a write and lets a read through
        - a suspension refuses reading as well
        - the operator acting as the tenant is held back only by a deletion
- `packages/nest/tests/a-held-back-tenant-is-refused-where-it-asks.test.js`
    - a tenant's state on its requests, on ${platform.name}
        - an open tenant reads and writes
        - read-only lets a read through and refuses a write with the reason
        - a route marked as writing nothing stays open under read-only, a writing GET does not
        - a suspension refuses reading too, and the operator note stays with the operator
        - a session opened before the state changed is held to it on its next request
        - lifting the suspension leaves an overdue invoice holding
        - another tenant is not held back by this one
        - the operator acting as the tenant passes a suspension, not a deletion
- `packages/nest/tests/a-read-only-tenant-may-come-back.test.js`
    - a read-only tenant entering the payment method it comes back with
        - is let through until its deletion day, though no invoice is open
        - is refused from its deletion day on
        - is refused where it cannot come back, though read-only: its subscription runs
    - a pilot whose deletion the platform holds past its day
        - enters a payment method and comes back through the route, its page having shown no day
        - its page having shown no day, it is refused with the day through the route once it is a
          pilot no more
        - the operator acting as it is refused, and nothing is written
        - its state offers the way back to its administrator alone, and names no day
        - its state read while it comes back beside it says neither a day nor that the day has come
        - where it cannot be read whether it is one, both requests are refused as read-only from the
          day on, and let through before it
    - the other exceptions stay as they were
        - a route through which the tenant leaves is let through on its deletion day as well
        - the route carries the mark of coming back, its preview the mark of writing nothing
- `packages/nest/tests/a-read-only-tenant-may-still-leave.test.js`
    - a read-only tenant leaving
        - is let through declaring the cancellation of its subscription, an invoice unpaid
          notwithstanding
        - is let through cancelling an add-on, an invoice unpaid notwithstanding
        - is let through ending its subscription at once, an invoice unpaid notwithstanding
        - is let through ending an add-on at once, an invoice unpaid notwithstanding
        - is let through after its subscription ended as well
        - asked without a request, as a scheduled job asks, follows the same rule
    - leaving is read-only’s exception alone
        - a suspended tenant is refused every way of leaving, an invoice unpaid or not
        - a tenant being deleted is refused every way of leaving
        - a read-only tenant is still refused changing the plan, booking an add-on and reinstating
          one
    - where the request is checked
        - each route a tenant leaves through carries the mark, and stays behind the administrator
        - a route of the application’s own through which a tenant leaves is let through with the
          same mark
        - the application’s guard, checking first on the same handler, lets it through as the
          platform does
- `packages/nest/tests/a-read-only-tenant-replaces-its-payment-method.test.js`
    - a read-only tenant replacing its payment method
        - is let through while one of its invoices is open
        - pays now as it replaces the payment method: let through while an invoice is open
        - is refused once none is open
        - is refused where nothing can say whether an invoice is open: no invoices are issued
        - writes nothing else: another write is refused, invoice open or not
        - reads its payment method as any read, without asking about invoices
        - asked without a request, as a scheduled job asks, follows the same rule
    - the exception is read-only’s alone
        - a tenant ${kind === 'suspended' ? 'suspended' : 'being deleted'} is refused, an invoice
          open or not
        - an open tenant replaces it without the invoices being asked
    - where the request is checked
        - the platform’s route carries the mark, and stays behind the billing permission
        - the application’s guard, checking first on the same handler, lets it through as the
          platform does
    - the platform as it starts
        - asks the tenant’s invoices, which ${open ? 'let it through while one is open' : 'refuse it
          where none is'}
        - asks the tenant’s invoices what an invoice a reason names is called
    - an invoice is open for the exception
        - where it was refused, and where it was paid in part
        - not where it was paid, nor for a tenant without a subscriber
- `packages/nest/tests/admin-resources.test.js`
    - a suspension is the platform's record
        - suspending records the reason with its note and who, audits it, and answers the state
        - a second suspension is refused, and the first keeps its note
        - suspending a tenant whose deletion has begun is refused, and nothing is recorded or
          audited
        - another tenant's deletion leaves a suspension of this one as it is
        - reactivating lifts the suspension and leaves an overdue invoice holding
        - reactivating a tenant that is not suspended is refused
        - an unknown tenant is refused by name
    - the administration reads each tenant with the platform's state
        - every row carries its state, and a suspended tenant is not active
        - the active and suspended filters are answered here, from the state
        - a suspended tenant past the first page is still found, and an active one is not lost
        - suspended or deactivated is one list, cut once, newest first
        - a port that ignores the filter still lists no suspended tenant as active
        - a status the platform does not answer goes to the application as it was
        - the platform's own filters cannot be set by the caller
        - the detail carries the state too
- `packages/nest/tests/the-access-state-is-read-through-the-bypass.test.js`
    - the access state is read through the bypass, whatever frame the caller is in
        - enforce on a reading request refuses a suspended tenant and lets a read-only and an open
          one through
        - enforce on a writing request refuses a suspended and a read-only tenant and lets an open
          one through
        - enforceUnlessChecked on a writing request the application did not check refuses a
          suspended and a read-only tenant and lets an open one through
        - assertAllowed at sign-in, writing nothing, refuses a suspended tenant and lets a read-only
          and an open one in
        - assertAllowed for a job that writes refuses a suspended and a read-only tenant and lets an
          open one through
        - a read-only tenant starts a payment while its invoice is open, the invoice read through
          the bypass as well
        - accessOf answers the state of each tenant with its reasons
        - viewOf answers each tenant's state with the invoice by its number and the deletion day
        - accessOfEach answers the state of every tenant from one read
        - tenantsHeldBack names the suspended tenant and neither the read-only nor the open one
        - endsNamed answers the read-only tenant's ended subscription with its deletion day
        - invoicesNamed answers the invoice an overdue reason names by its number
    - the operator's suspension is written through the bypass, whatever frame the caller is in
        - a suspension is recorded, and a second one answers null
        - reactivating finds the suspension and lifts it in one frame, and leaves the other reasons
        - reactivating a tenant that is not suspended answers null
    - without a bypass bound
        - the reasons are read in the frame the caller runs in
        - inside the tenant's frame a suspended tenant is refused as before
    - the platform's own tenant routes, as SaaSiCatModule composes them
        - their guard refuses a suspended tenant whose reasons a policy shows only inside the bypass
        - the route that answers the state tells the suspended tenant it is suspended
- `packages/nest/tests/the-platforms-tenant-routes-check-the-access-state.test.js`
    - the platform's tenant guard asks the state once the application let the request in
        - an application guard that refuses ends it before the state is read
        - a suspended tenant is refused on a read
        - a read-only tenant reads, and is refused a write
        - the tenant is the application's resolver's, not another value on the request
        - a request without a tenant is refused rather than let through unchecked
        - where the application already checked the request › the operator it let through, acting as
          the tenant, is not refused again
        - where the application already checked the request › a deletion stops the operator in the
          application check itself
        - where the application already checked the request › a check for another tenant does not
          stand for this one
        - where the application already checked the request › a check on another request does not
          stand for this one
        - a route that answers the tenant's own state is let through in every state, unread
        - the application's own check lets the same route through
        - without the service, as in a module wired by hand, the application guards decide alone
    - which routes the check reaches
        - there are tenant controllers to look at
        - every controller that reads the tenant from the request passes through the guard
        - exactly these routes let a read-only tenant through with a writing method
        - exactly these routes start a payment
        - exactly these routes let a tenant leave
        - exactly these routes let a tenant come back
        - exactly these routes answer the tenant's own state
- `packages/ui-vue/tests/a-tenant-action-follows-the-platforms-state.test.js`
    - a tenant row offers what the platform's state allows
        - an open or read-only tenant can be suspended, not reactivated
        - a suspended tenant can be reactivated, not suspended again
        - a tenant being deleted offers neither
        - a tenant the application deactivated is not offered a reactivation that would change
          nothing
        - a row without a state falls back to isActive
        - other actions are not the state’s to decide
- `examples/notesapp/tests/integration/a-former-customer-pays-through-a-mailed-link.integration.test.mjs`
    - a former customer of the notes app pays through a mailed link, on PostgreSQL
        - is sent the link, pays on the page it leads to, and reads afterwards that it is paid

<!-- END proof -->

### SC-ADM-053 — The operator sees every reason a tenant is held back for

🟢 🔒 The operator's page for a tenant names every reason it is held back for (`SC-ADM-062`), the
oldest first: what it is, the day it began in the installation's days, the operator's own note on
a suspension, and an invoice unpaid on its due date by its number, with the way into the record of
the subscriber it belongs to (`SC-PRIC-104`). A tenant held back by nothing says so. Where the
installation cannot read invoices, an unpaid invoice is still listed as a reason, without a number.
The list beside it keeps showing only the state.

_Source:_ #337 (decided 2026-11-09)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-read-only-tenant-replaces-its-payment-method.test.js`
    - the platform as it starts
        - asks the tenant’s invoices what an invoice a reason names is called
- `packages/nest/tests/a-tenant-reads-its-invoices.test.js`
    - an invoice a reason names
        - is named by its number and subscriber, read past the tenant policy, and one not found is
          left out
- `packages/nest/tests/admin-resources.test.js`
    - the detail names every reason a tenant is held back for
        - the oldest first, a suspension with its note and an invoice by its number and subscriber
        - an invoice where invoices cannot be read is named as none, and the reason stays
        - none for a tenant held back by nothing
- `packages/ui-vue/tests/component/tenant-detail-shows-why-a-tenant-is-held-back.test.ts`
    - the tenant detail's access section
        - names each reason, the oldest first, with its day in the installation, the note and the
          invoice linked to its record
        - an invoice the server could not name is still a reason
        - a tenant held back by nothing says so
        - is not shown where the server names no reasons
    - an ended subscription in the tenant detail's access section
        - names the deletion day, and every download of the export with its day and who took it, the
          oldest first
        - says that nobody has taken the export yet where no download is recorded
        - names no deletion day while the end is not recorded yet
        - names neither a deletion day nor downloads beside the reasons of other kinds
    - whoever took the export
        - "${by}" reads as "${reads}" in ${locale}
    - the days on a tenant’s page
        - are written as ${locale} writes them, in ${timeZone}
        - are a dash where there is none
    - two reasons of one kind that began at the same moment
        - stay two rows when the list is read again, each by its own reason

<!-- END proof -->

### SC-ADM-058 — The operator sees where a tenant's deletion stands

🔵 _(Superseded on 2026-12-15 by `SC-ADM-063`.)_ 🔒 The operator's page for a tenant and the
record of its subscriber say whether its deletion is scheduled, due, halted — with every reason that
holds it and what each one names — under way, retried after a failure, or done; the record also once
the application no longer has the tenant (`SC-ADM-021`). A deletion halted by the installation's
mark is the operator's preview (`SC-PRIV-021`). The pages only show: what lets a halted deletion go
on is the operator's act elsewhere.

_Source:_ #338 (decided 2026-11-17)

### SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it

🟢 🔒 The operator's page for a tenant and the record of its subscriber say whether its deletion is
scheduled, due, halted — with every reason that holds it and what each one names — under way,
retried after a failure, or done; the record also once the application no longer has the tenant
(`SC-ADM-021`). A deletion halted by the installation's mark is the operator's preview
(`SC-PRIV-021`). The record only shows. The tenant's page offers the operator's own deletion where
they may make it (`SC-ADM-020`, `SC-ADM-075`), and says what is in the way where they may not; a
deletion halted over a lost commercial record goes on only on the operator's word at the command
line (`SC-PRIV-031`).

_Source:_ #338 (decided 2026-11-17), #339 (decided 2026-11-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/where-a-tenants-deletion-stands.test.js`
    - a deletion not begun waits for its day in the installation
        - at ${now.toISOString()} it is ${kind}
        - nothing to show for a tenant with neither an end nor a record
        - its day has ${hasCome ? '' : 'not '}come on ${today}
    - a begun deletion stands where its record says
        - a run holding a fresh claim is erasing, counting the stores done
        - a claim ${name}: ${kind}
        - a deletion retried names its attempts and the failure it met last
        - begun, held by no run and failed nowhere, it waits for the next run as under way
        - a call that timed out keeps its claim, and the deletion is under way with that failure
        - a store that took the commercial record along halts it, naming the store and the parts
        - a halt after a loss was accepted names what is missing beyond it, not what was accepted
        - a kept halt on a database whose mark does not match names the mark first, then the halt
        - a mark that does not match holds an open deletion before its next store
        - a subscriber or a contract asked before the beginning holds nothing once it began
        - a closed deletion is done, also once no end holds its tenant any more
        - a run ${goesOn ? 'goes on with' : 'leaves'} ${name}
- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - what is read of a deletion the operator began
        - before its day: under way on the tenant’s page and in its subscriber’s record, with why
          and when, and by nobody’s name
        - held past its day: the same routes, which say since when and on which day it was found
          held
        - carried out: the subscriber’s record still says all of it, the tenant’s page is gone
        - stands where the audit log cannot be written
- `packages/nest/tests/an-operator-reads-where-a-deletion-stands.test.js`
    - a tenant's deletion is served on its page and in its subscriber's record
        - with the tenants and their billing, both routes answer and the manifest announces them
        - a tenant whose subscription never ended has no deletion
        - a tenant the application does not have is answered as not found, by code, and no deletion
          is read
        - a subscriber there is not is answered as not found, by code, and no deletion is read
        - the tenant, the subscriber and the deletions are read outside the tenants' row-level
          policy
        - without ${without}, neither route nor the capability exists
    - who reads a tenant's deletion and deletes one
        - the routes are mounted where everything is on
        - a signed-in tenant user is refused by name, the platform's administrator passes
    - mounted by hand
        - without the bypass port, it refuses to start rather than read in a tenant scope
- `packages/nest/tests/an-operator-resumes-a-halted-deletion.test.js`
    - a deletion the operator resumed
        - is read as under way and not as retried, and once it closed with the resumption on its
          record
- `packages/nest/tests/where-a-deletion-stands-is-read-naming-no-person.test.js`
    - a deletion not begun, on the tenant page
        - over an unmarked database on its day is halted, naming the identifier to mark it with;
          marked, it is due
        - before its day is scheduled, with what would hold it were the day today
        - is halted while a contract concluded since runs past the end, and due where the contract
          ended with it
        - is halted where the tenant has no subscriber to keep the record with
        - names every reason that holds it, in the order the run asks them
        - is due, not held, where the change of plan has no run that would make it
        - is due, not held, where the tenant whose change of plan is due never had a contract
        - names its day all the same while the platform holds it, ${what}: due and held on it,
          forecast before it
        - is nothing to come where the reason holding the tenant was lifted, though its end stands
        - is nothing to come for a tenant whose subscription never ended
    - a deletion done, on the record of its subscriber
        - is read once the application has no tenant any more, with every store, the commercial
          record, the reminders and the downloads, naming no person
        - of a tenant that came back once, keeps the reminders and downloads of the end it was
          deleted for
        - names no person while the deletion is under way and the rows still name them
        - counts a reminder that reached nobody as 0, and one not delivered as not delivered
        - says on both pages that a suspension kept the export from being taken between the end and
          the deletion
    - a deletion begun and stopped
        - by a store that took the commercial record along is halted, naming the store and what fell
        - by stores listed otherwise than when it began is retried, with the code
    - the record of a subscriber
        - shows its own tenants' deletions and not another subscriber's
        - reads the pilots among its tenants in one go, and one that cannot be read holds that one
          alone
        - shows the deletion still to come first, then the begun ones, each with its own reminders
          and downloads
- `packages/ui-vue/tests/component/an-operator-deletes-a-tenant.test.ts`
    - the button at the tenant’s deletion
        - %s it is there
        - %s there is none
        - a pilot with a contract ahead: no button, and each reason says what to do
        - a tenant no end decides a deletion for has no such section
- `packages/ui-vue/tests/component/subscriber-record-shows-its-deletions.test.ts`
    - the subscriber's record shows its tenants' deletions
        - a tenant the application no longer has, named by its id, with all that is recorded of its
          deletion
        - a deletion just begun says what is not there yet
        - a deletion halted for a lost commercial record marks the part that fell
        - a deletion still to come shows where it stands, and no record yet
        - two tenants, each with its own deletion, in the order the server gives them
        - a subscriber with no deletion says so
        - a read that fails says so, and asks again on retry
        - a subscriber the platform does not have shows nothing to delete
        - without the capability, nothing is asked and no section is shown
    - the record shows a deletion and offers none
        - ${when}, which the tenant's page offers to delete, with the manifest serving the deletion
        - begun and halted for a lost commercial record: its record names the command that resumes
          it, and offers nothing to press
- `packages/ui-vue/tests/component/tenant-detail-shows-where-its-deletion-stands.test.ts`
    - the tenant detail shows where the tenant's deletion stands
        - $label: its pill and what it says
        - a retried deletion names its last failure, by store, step and code
        - a halted deletion lists every reason, in the order the run asks them
        - before its day, it says what would hold the deletion were the day today
        - a begun deletion leads into the record kept with its subscriber
        - a deletion not yet begun has no record to lead into
        - a tenant with no deletion to come shows no section
        - a tenant the application does not have shows no section
        - a read that fails says so, and asks again on retry
        - without the capability, nothing is asked and no section is shown
- `packages/ui-vue/tests/subscriber-record-resource.test.js`
    - subscribersResource.deletions
        - asks for the deletions of the subscriber's tenants by its id, escaped
        - an unknown subscriber is refused with its code
        - an answer with no body is an error, not a subscriber with no deletions
- `packages/ui-vue/tests/tenant-subscriber-resource.test.js`
    - tenantsResource.deletion
        - asks where the tenant's deletion stands, with its slug escaped
        - a tenant with no deletion to come answers none
        - an unknown tenant is refused with its code, not answered as one with no deletion
        - an answer with no body is an error
- `packages/ui-vue/tests/use-tenant-deletion.test.js`
    - useTenantDeletion — on the tenant's page
        - where the manifest announces it, it is read for the tenant
        - with ${label}, nothing is asked and nothing is shown
        - another tenant is another deletion, and no tenant asks nothing
        - a tenant the server does not know shows nothing, and no error
        - ${why} is an error, with nothing shown
    - useSubscriberDeletions — in the subscriber's record
        - where the manifest announces it, the deletions of the subscriber's tenants are read
        - with ${label}, nothing is asked and none is shown
        - a subscriber the server does not know shows none, and no error
        - a read that fails otherwise is an error, with none shown
- `packages/ui-vue/tests/where-a-deletion-stands-is-worded.test.js`
    - where a deletion stands, by state
        - scheduled, with nothing that would hold it, names its day
        - due names the day it has been due since
        - under way names when it began and how many stores have erased
        - begun by the operator › and reached by no run yet: that the next run erases the data
        - begun by the operator › and reached by a run: how far it got, as any other
        - begun by the operator › and failed before any store was counted: how far it got, and the
          failure
        - begun by the operator › begun by its day and not counted yet: how far it got, not the
          operator
        - under way past a store that did not answer names the failure and explains it
        - retried after an application's failure names the attempts and the code as it was kept
        - retried because the stores changed says that it does not pass by itself, and what to do
        - deleted names the moment it closed
        - every state has a label in both languages and a tone, and none says another state
    - every reason that holds a deletion, with what it names
        - a deletion due on an unmarked database says how to mark it, with its identifier
        - a database marked as another installation names both identifiers
        - three reasons at once are three sentences, in the order the run asks them
        - a pilot, a suspension, and that a pilot cannot be told say from the day on what the next
          run does once they are gone
        - a change of plan that is due says what the deletion would lose, where to read why it
          fails, and what the next run does once it is made
        - an account that cannot be read says that nobody would know what is lost, where to read
          why, and what the next run does once it can be
        - before the day they are the forecast alone: no run deletes the tenant next
        - a contract beside the pilot says nothing of the next run, and each stays its own sentence
        - before its day, what would hold it is the forecast, said as one
        - a store that took part of the commercial record is named, with each part before and after
        - a loss the operator accepted is not named as missing again, only what fell after it
        - a commercial record found short with no store to lay it at says so without one
        - in German, the same reason in German, with the same identifier
    - a failure the platform found itself
        - ${code} is explained in both languages, after the code
- `tests/the-api-schema-names-why-a-deletion-is-held.test.js`
    - the admin API schema for a deletion
        - names every reason a deletion does not go on that a page is told, and no other
        - names the parts of the commercial record a halt can name
        - names what the platform holds a deletion for past its day
        - names the kinds of reason an operator gives, and how long a reason is
        - names every code the operator’s own deletion is refused with

<!-- END proof -->

### SC-ADM-071 — Taking away what holds a deletion says first what becomes of it

🟢 🔒 A pilot and a suspension hold the deletion of a tenant whose subscription has ended
(`SC-PRIV-030`), so revoking the one or lifting the other can have the next run delete the tenant,
for good and without another reminder. The dialog that confirms it says which of these it is, with
the deletion day: the tenant is deleted on that day, unless something else holds the deletion then;
the next run deletes it, because the day has come and nothing else holds the deletion; or something
else holds it still, and what. Where the deletion has begun or is done, it says that this changes
nothing about it. It can be confirmed only once the platform has answered where the deletion stands,
and where that could not be read, the dialog says so.

That holds wherever the administration offers the two: revoking on the pilots page and in the tenant
list, lifting in the tenant list and on the tenant's page. Where the subscription runs, or the
installation does not serve the deletion (`SC-ADM-063`), the dialog says nothing of a deletion.

Where it stops: an application's own dialog says what the application has it say. Marking the
installation (`SC-PRIV-021`) lets every deletion that is due begin, and the command names none of
them; each tenant's page does (`SC-ADM-063`).

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/a-hold-is-released-knowing-what-is-deleted.test.js`
    - what taking a hold away does to the deletion
        - the pilot's mark, where ${when}: ${withoutPilot.kind}
        - the suspension, where ${when}: ${withoutSuspension.kind}
    - which tenant action takes a hold away
        - '${actionKey}': ${released ?? 'none'}
    - the sentence is in the language of the interface
        - ${released}, ${language}: where ${when}
    - the deletion is read before the sentence is said
        - ${released}: for the tenant asked about, and the answer waits for it
        - ${released}: where ${what}, it says it could not be read
        - with ${what}, nothing is read and nothing is said
    - one answer is given at a time
        - a second one asked for meanwhile takes the place of the first
        - one whose page was left meanwhile is not given
- `packages/ui-vue/tests/component/a-tenant-action-says-what-it-lets-be-deleted.test.ts`
    - lifting a suspension in ${place}
        - ${locale}: the dialog says above the reason that the next run deletes the tenant
        - it cannot be confirmed until the deletion is read, and then it can
        - where the deletion cannot be read, it says so and can be confirmed
        - where the subscription runs, the dialog says nothing of a deletion
        - where the platform does not serve the deletion, none is read
        - suspending one reads and says nothing
    - the other actions of the tenant list
        - revoking a pilot says what becomes of the deletion the pilot's mark holds
        - an application's own action reads and says nothing
    - a dialog closed before the deletion was read
        - says of the next tenant what is so for that one
        - says nothing in the dialog of an action that takes no hold away
    - on the tenant's page, the deletion shown is read again once the suspension is lifted
- `packages/ui-vue/tests/component/the-pilots-page-says-what-a-revocation-deletes.test.ts`
    - revoking a pilot whose tenant is due to be deleted
        - ${locale}: the dialog says the next run deletes it, and since when it is due
        - nothing is asked until the deletion is read
        - pressed twice before the deletion is read, it is asked once
        - where the deletion cannot be read, the dialog opens and says so
        - cancelled, nothing is sent
        - confirmed without a second factor, the pilot is revoked
        - with the second factor, the dialog says it before the code is asked for
    - revoking any other pilot
        - where no deletion is to come, the dialog says the subscription remains
        - where the platform does not serve the deletion, none is read and the dialog is as before

<!-- END proof -->

### SC-ADM-054 — A tenant's users read why it is held back

🟢 🔒 Every user of a tenant held back (`SC-ADM-062`) reads why above the application, in every
state a session of theirs is in, a suspension and a deletion under way included: the state in the
words a refused request uses for it, and beneath it every reason, the oldest first, each with the
day it began in the installation's days. A sign-in the state refuses says why itself. An invoice
unpaid on its due date is named by its number only to a user holding the billing permission
(`SC-UI-023`), who can pay it there while the tenant is read-only (`SC-PRIC-128`) and is told before
paying when the account opens again; every other user is told who can pay it. The operator's note on
a suspension stays with the operator (`SC-ADM-053`). Of the routes the access check guards, those
that answer the state are the only ones a suspension lets the tenant's users through, and they
answer nothing but the state.

_Source:_ #337 (decided 2026-11-09)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-tenant-is-held-back-by-its-strictest-reason.test.js`
    - a request writes by its method, unless its route says otherwise
        - reading the tenant's own state is a read, whatever the method
- `packages/core/tests/a-tenant-reads-why-it-is-held-back.test.js`
    - a tenant's users read why it is held back
        - nothing where the tenant is open
        - every reason, the oldest first, each from its day in the installation and nothing more
        - the invoice by its number where the numbers are handed over, and only an overdue one
        - a user without the billing permission is told no number, and cannot pay, whatever is
          handed over
        - an invoice the numbers do not name is named as none, and the reason stays
- `packages/nest/tests/a-tenant-reads-why-it-is-held-back.test.js`
    - a tenant's users read why it is held back
        - where no invoices are issued, every user: the session's tenant, each reason from its day
          in the installation, no invoice by number
        - whoever holds the billing permission: the invoice by its number, and paying where it is
          collected
        - where nothing is collected through a gateway, the invoice is named and nothing can be paid
        - the day is UTC's where the installation names no zone
        - without the access service, as in a module wired by hand, the tenant is open
- `packages/nest/tests/the-platforms-tenant-routes-check-the-access-state.test.js`
    - the platform's tenant guard asks the state once the application let the request in
        - a route that answers the tenant's own state is let through in every state, unread
        - the application's own check lets the same route through
    - which routes the check reaches
        - exactly these routes answer the tenant's own state
- `packages/ui-vue/tests/a-tenant-reads-why-it-is-held-back.test.js`
    - the tenant's state, as its users read it
        - reads it from the route every user reads, under the prefix the app gives
        - a user ${reader} is answered by that one route, and the permission's route is not asked
        - where the route is not there, nothing to show, no error, and nothing else asked
        - a failure is an error, and the state read before stays
        - an answer without a state it knows is an error, not an open tenant
    - while the page is open
        - reads again every minute, and not once the page is gone
        - each read, on mount and every minute after, is one request to the route every user reads
        - a hold begun during the session shows on the next read, and goes once lifted
        - an answer that arrives after a newer one does not put back what it replaced
- `packages/ui-vue-tenant/tests/component/a-held-back-tenant-reads-why.test.ts`
    - the banner of a tenant held back
        - shows nothing where the tenant is open
        - shows nothing where no route answers
        - to a user who may pay: the state, the invoice by number from its day, and paying with when
          it opens again
        - paying starts the payment, says what it set going, and reads the state again
        - to a user without the billing permission: no number, nothing to press, and who can pay
        - to a user with the permission where nothing is collected here: the number, and nothing to
          press
        - suspended, nothing is offered to pay, since a suspension lets no payment through
        - suspended, a user without the billing permission is not sent to somebody who cannot pay
          either
        - where an ended subscription holds it back as well, paying is offered without promising it
          opens again
        - a hold begun while the page is open shows on the next read, and goes once lifted
    - the banner of a tenant whose subscription ended
        - tells a user who is not its administrator the last day it can read and the day its data is
          deleted on, and offers no export
        - tells its administrator the same two days
        - names the two days in German to a German reader
        - once the deletion day has come and nothing has deleted the data, says the deletion is due
          and that it can still read
        - says the deletion is due in German to a German reader
        - being deleted past the deletion day, names the two days as days and says nothing of
          reading now
        - names no days while the end is not recorded yet
        - while suspended, names no day and says nothing of reading now, and offers no export
        - while being deleted, names the two days as days and says nothing of reading now
        - while being deleted, names the two days as days in German to a German reader
    - the banner of a tenant whose deletion only the platform holds
        - tells a held pilot's administrator that it can read, with no day of reading or deleting,
          and offers its export and its return
        - in German, the same: no day, the export and the return offered
        - where nobody can tell whether it was a pilot, offers the export and no return, and says
          nothing in its place
        - tells a user who is not its administrator the same, and offers no export
        - held by a suspension: suspended, no day, and no export
    - the tenant's export, taken from the banner
        - is offered to its administrator as a button named for what it downloads, reached from the
          keyboard
        - downloads the export and saves it under the name the server offers
        - is busy while it downloads, and cannot be pressed a second time meanwhile
        - is offered to nobody the server does not say may take it
        - refused, says why in the sentence each refusal is worded with, never its code
        - refused in German, says why in German
        - failed without a code the platform words, says the export did not arrive, and leaves the
          banner as it was
        - refused with a code the platform does not word, says the export did not arrive rather than
          the code
        - where the connection breaks, says the export did not arrive
    - the tenant's export, where the application delivers it
        - the button starts the application's own download, and nothing is loaded from the platform
        - is busy while the application's download runs, and cannot be pressed a second time
          meanwhile
        - where the application's download fails, says the export did not arrive and leaves the
          banner as it was
        - where the platform serves it, the button downloads it as before and the application's
          action is not started
        - where nothing listens, says so in the console once the export is offered, before anybody
          presses
        - where nothing listens, pressing says the export did not arrive, and nothing is loaded from
          the platform
        - where the export is not offered, nothing is said in the console, whether or not anything
          listens
    - the banner asks its state from one route
        - to a user who may pay: one request a minute, to the route every user reads, and nothing
          refused
        - to a user without the billing permission: one request a minute, no number, nothing to pay,
          and nothing refused
    - the banner of a tenant whose subscription ended, on what it keeps itself
        - tells every user, not only its administrator, what to keep and how many, beneath the
          reasons
        - to a German reader, in the application's German words where it gives them, else in
          English, and counts as German writes them
        - shows no list where the application %s
        - while suspended, neither asks nor shows what it keeps
        - where it cannot be read, leaves the banner as it was and says nothing of the failure
        - is asked once for the page, not with each read of the state every minute

<!-- END proof -->

### SC-ADM-056 — A tenant's page asks its state from one route, which refuses none of its users

🟢 🔒 Where the installation serves its tenants, a page that shows a tenant's state (`SC-ADM-054`)
asks one route for it, on opening and again while it stays open, and that route answers every
signed-in user of the tenant in every state: none of them is refused for not holding the billing
permission (`SC-UI-023`), and none for an installation that issues no invoices, so a page left open
puts no refused request into the installation's logs. Where invoices are issued, a user holding the
billing permission is told in the same answer what the permission's own route tells them — the
invoice by its number and whether it can be paid here — by the same rule that decides who passes
that route; every other user, and every user where no invoices are issued, is told neither.

_Source:_ #512 (decided 2026-11-14)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/every-user-reads-the-tenants-state-from-one-route.test.js`
    - one route answers every user's read of the state, on ${platform.name}
        - where the installation issues invoices › ${state}: a user holding the billing permission
          reads the invoice by number and paying, as the permission's route answers them
        - where the installation issues invoices › ${state}: a user without the permission reads no
          number and cannot pay, and is not refused
        - where the installation issues invoices › ${state}: the operator reads what the
          permission's route answers them
        - where the installation issues no invoices › ${state}: ${role} reads the reasons, no number
          and no paying, and is not refused
        - where the application decides who holds the permission › the application's role reads the
          number from the route every user reads
        - where the application decides who holds the permission › the tenant's administrator, whom
          the application's rule leaves out, reads no number
        - where the permission refuses by throwing › the refusal reads as not holding it: no number,
          and the state is answered
        - where the permission's own check fails › the read fails rather than taking the failure for
          an answer about the user
    - the composed module tells the invoices by number exactly where it mounts them
        - with invoices issued and collected: the number and paying, to whoever holds the permission
        - without invoices: no number and no paying, to the tenant administrator too
- `packages/ui-vue/tests/a-tenant-reads-why-it-is-held-back.test.js`
    - the tenant's state, as its users read it
        - a user ${reader} is answered by that one route, and the permission's route is not asked
    - while the page is open
        - each read, on mount and every minute after, is one request to the route every user reads
- `packages/ui-vue-tenant/tests/component/a-held-back-tenant-reads-why.test.ts`
    - the banner asks its state from one route
        - to a user who may pay: one request a minute, to the route every user reads, and nothing
          refused
        - to a user without the billing permission: one request a minute, no number, nothing to pay,
          and nothing refused

<!-- END proof -->

### SC-ADM-025 — An operator gets a description of the invoicing procedure to document its own on

🟢 💰 German bookkeeping rules (GoBD) ask an operator to document how
its invoices are produced, numbered, corrected, archived, accessed and kept. SaaSiCat's
documentation describes each of those steps as SaaSiCat performs them, and names which parts the
installation's adapters and settings decide, so the operator writes only what is its own.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `tests/the-invoicing-procedure-names-what-an-installation-decides.test.js`
    - the page names every setting of the file the invoicing reads
    - the page names every port an application wires into the invoicing chain

<!-- END proof -->

### SC-ADM-026 — The administrator changes what the tenant pays; billing needs the billing permission

🟢 🔒 Changing a plan, booking an add-on and cancelling are not things any signed-in user of a tenant
may do. The plan, the usage and a change's preview stay open to
everyone who is signed in; the invoices, the account and the payment method, reading and changing
alike, are for whoever holds the billing permission (`SC-UI-023`), which the tenant's administrator
holds unless the application says otherwise.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-route-that-costs-money-asks-for-the-role.test.js`
    - who of a tenant may do what
        - the tenant controllers are found, and each route carries its metadata
        - every route that writes asks for the tenant administrator
        - every route that only reads or previews is open to every signed-in user
        - the reads that are the administrator's alone are these, and ask for the role
        - the billing area asks for the billing permission and nothing beside it, reading included
        - the routes the split is about are among them, each on its side
- `packages/nest/tests/a-tenant-is-handed-the-days-of-its-add-ons.test.js`
    - who may make an add-on change, as its preview says
        - the administrator may book and cancel what the previews show
        - a member reads both previews, and is told the administration makes the change
- `packages/nest/tests/a-tenant-is-handed-the-days-of-its-plan.test.js`
    - who may make a change, as its preview says
        - the administrator may, and is told so
        - another user of the tenant sees the preview, and is told the administration makes it
    - who may make a change, as the subscription says
        - the administrator may
        - another user of the tenant reads the subscription, and may not
- `packages/nest/tests/an-end-at-once-preview-says-who-may-end.test.js`
    - an end-at-once preview
        - says the administrator may end the subscription
        - shows another user what ending would credit, and says they may not end it
        - of one booking says the same
- `packages/nest/tests/the-cost-routes-require-the-tenant-admin.test.js`
    - the cost-relevant tenant routes
        - the controller declares some, and each one is a real route
        - a caller without a role is refused, with the code the client reads
        - an unauthenticated caller is refused separately
        - the tenant's own administrator is admitted
        - `role` is honoured where `platformRole` is absent
        - a platform operator is admitted too
        - a plain member is refused
- `packages/ui-vue/tests/use-tenant-subscription-bundles.test.js`
    - whether the reader may book, cancel or switch an add-on
        - is asked of the subscription, and true until it is answered
        - is true where the server says so
        - is true where the server does not say, as one that predates it
        - is true where the read fails, and the failure does not reach the caller
- `packages/ui-vue-tenant/tests/component/a-newer-add-on-version-is-offered-beside-the-add-on.test.ts`
    - a newer add-on version, read by a user who may not take it
        - shows what is offered beside the booking, and no way to take it
        - read by the administrator, offers to take it
- `packages/ui-vue-tenant/tests/component/a-newer-version-is-offered-beside-the-plan.test.ts`
    - the offer beside the plan, read by a user who may not take it
        - shows what is offered, and no way to take it
        - read by the administrator, offers to take it
- `packages/ui-vue-tenant/tests/component/a-preview-says-who-makes-the-change.test.ts`
    - the preview of a plan change
        - read by a user who may not change it, says the administration makes the change
        - read by the administrator, goes on to the confirmation
        - from a server that does not say, goes on as it did
    - the preview of an add-on's booking or cancellation
        - of %s, read by the administrator, offers to confirm it
        - from a server that does not say, offers to confirm it as it did
- `packages/ui-vue-tenant/tests/component/a-retired-add-on-version-is-announced-beside-the-add-on.test.ts`
    - the add-ons, read by a user who may not change the subscription
        - in the plan section, offer neither reinstating nor switching, and say why
        - in the plan section, read by the administrator, offer both
        - on the add-ons page, offer neither booking, cancelling nor switching, and say why
        - on the add-ons page with nothing booked, say so without the way to book
        - on the add-ons page, from a server that does not say, offer all three as before
- `packages/ui-vue-tenant/tests/component/a-retired-version-is-announced-beside-the-plan.test.ts`
    - a retired version, read by a user who may not change the subscription
        - is told, with neither the switch nor a cancellation offered, and why
        - read by the administrator, offers both and says nothing of the administration
- `packages/ui-vue-tenant/tests/component/a-withdrawn-feature-is-told-beside-the-plan.test.ts`
    - ending at once, read by a user who may not end
        - shows what ending would credit, and says the administration ends it
        - where the preview says the reader may end, offers the confirmation

<!-- END proof -->

### SC-ADM-027 — An operator joins a returning customer's new tenant to the subscriber it had

🟢 🔒 Self-registration creates a subscriber of its own
(`SC-REG-022`): matching a sign-up to an existing subscriber by an email address would hand whoever
types that address into the form another customer's record. A customer whose earlier tenant is
deleted and who signs up again is therefore joined by the operator, who declares that the new
subscriber is the same legal entity, with the second factor (`SC-ADM-019`) and a reason
(`SC-ADM-020`); a different entity is a transfer, as `SC-SUB-017` has it. The new tenant then
becomes the earlier subscriber's live tenant (`SC-SCOPE-012`), and its subscription with its
contract, its account and its payment method move to it, together with the master data sign-up
collected (`SC-PRIC-032`): the billing address and the invoice email replace what the earlier record
kept, and a legal name or tax identifier that differs is recorded as a correction of the same entity
(`SC-SUB-017`). Later invoices carry that subscriber, its customer number and the details just given
(`SC-PRIC-092`), and the contract keeps the party copy it was concluded with, which names the same
legal entity (`SC-AUD-020`). Documents already issued keep the parties they copied (`SC-PRIC-143`),
and the record created at
sign-up names the subscriber it was joined to, so `SC-ADM-021`'s one record shows the customer's
whole history. A subscriber with a live tenant is not joined to a second one.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/subscriber-join-cli-flow.test.js`
    - the preview is the command, and the join the second one
        - without --apply it previews the two so numbered, and asks for neither factor nor
          confirmation
        - with --apply it asks for the second factor and the confirmation, joins as the operator and
          records it
        - says where the subscriber joined brings no payment method that none is in use afterwards
    - the command is refused
        - for a customer number no subscriber has, before anything is previewed
        - with --apply and no reason, before it asks for anything
        - as the platform refuses the join: 6 where the subscribers are not what a join needs, 1 for
          what was given
    - subscribers join
        - prints the preview without --apply, and what was joined with it
- `packages/nest/tests/an-operator-joins-a-returning-customer.test.js`
    - the operator joins a returning customer's subscriber into the one it had
        - the preview puts both side by side and says what moves, is replaced and corrected
        - the preview says which payment methods go out of use, and which take over
        - the join answers the subscriber everything moved to, and both records say so
        - the list marks a subscriber joined with the one it was joined into
        - is announced and served only where joins are on
    - a join the database aborts
        - is tried once more, and recorded once
        - a second time, is answered with what aborted it, and nothing is recorded
        - is not tried again where the platform refuses it
    - a join whose preview changed
        - is shown as it stands once the transaction that refused it is over, still for every tenant
        - is not tried again where the new preview cannot be read
    - a join is refused
        - without a reason, before anything about the subscribers is asked
        - where the operator declares another legal entity
        - into itself
        - into a subscriber that still has a live tenant, naming it
        - from a subscriber without a live tenant
        - for a subscriber joined already, either way
        - as invalid where it keeps written off an invoice of which nothing is, and nothing moves
        - for a subscriber nobody keeps
        - where what it would do changed since the preview, with the preview as it stands
    - a join while the subscriber to join is being reduced to what its documents need
        - is refused, naming it, and nothing moves
        - is made into a subscriber that is being reduced: it gains the tenant, and its reduction is
          abandoned for it
    - a join while a deletion of either subscriber's tenants is under way
        - is refused into a subscriber whose tenant is being deleted, naming it, and nothing moves
        - is refused from a subscriber whose tenant is being deleted, naming it
        - is made once that deletion has closed
        - is made where only an unrelated subscriber's tenant is being deleted
    - a returning customer whose earlier tenant the platform deleted
        - leaves the subscriber it had without a live tenant, its link ended as the deletion closed
        - is joined into the subscriber it had
    - a subscriber joined
        - takes no correction of its identity or its business status
    - a payment method confirmed on a form opened before the join
        - is recorded for the subscriber it was joined into, and is the one in use there
        - is recorded there where the join moved the setup while the confirmation waited for it
        - follows the earlier subscriber where it was joined in turn into one before it
        - is refused where the session is another subscriber's, joined or not
    - a change of a subscriber that waited for its join
        - made by the tenant's user${where}, lands at the subscriber it was joined into
        - made by the operator, is answered as a change of a joined subscriber is
        - that failed for another reason, is passed on as it failed
    - the subscriber a reference kept outside the installation belongs to
        - names a cycle no join could write, rather than following it
    - joining subscribers
        - turned on without anywhere to join them, refuses to start, saying so
        - refuses to start beside a database that would let a join leave rows behind
    - a join takes a write-off back on a day
        - the installation’s, whatever the server’s, at the moment it is made
- `packages/ui-vue/tests/component/an-operator-finds-a-subscriber.test.ts`
    - the list of subscribers
        - marks a subscriber joined into another with the one it was joined into
- `packages/ui-vue/tests/component/an-operator-joins-a-returning-customer.test.ts`
    - joining a returning customer's subscriber into the one it had
        - is offered on a subscriber with a live tenant where joins are served, and nowhere else
        - finds the earlier subscriber, shows both with what moves and changes, and joins them as
          confirmed
        - says where this subscriber brings no payment method that none is in use afterwards
        - a join refused while a tenant of either subscriber is being deleted says so in words
        - a record joined into another says where everything went, leads there, and takes no
          correction
        - the earlier record names the subscribers joined into it, leading to each
    - a join names what was written off, and the operator may keep an invoice written off
        - names no invoice written off where there is none
        - one invoice is owed again by default, named with its amount and day, and the join keeps
          nothing
        - keeping one written off asks for its reason at the field, and sends it
        - one an earlier join kept comes kept, with the reason and the day of then, and what it owes
          beside it
        - what this subscriber brings kept written off is only named
        - each invoice is a group of its own, named for a screen reader
        - a preview that changed before the join is shown anew, keeping what was chosen, and the
          join goes with its digest and is made
- `packages/ui-vue/tests/use-subscriber-join.test.js`
    - useSubscriberJoin
        - is offered only where the manifest announces joins
        - finds the earlier subscriber among those without a live tenant, never itself or one joined
        - previews joining the subscriber on screen into the one chosen
        - joins behind the second factor, announces where it went, and hands the result on
        - writes nothing and announces nothing where the operator steps back from the second factor
        - joins the subscriber that was on screen when the prompt opened

<!-- END proof -->

### SC-ADM-028 — An operator reads a subscriber's charges beside its tenant

🔵 _(Superseded on 2026-10-25 by `SC-ADM-037`.)_ 🔒 The tenant's page shows the charges of its
subscriber's account, newest first: each with the title its contract line had when the contract was
concluded, its period, what made it arise, when it became due, and its net amount in its currency.
The section names whose account it is, by customer number and legal name, and says so when the
tenant has no subscriber. It is read only and shows no total: without invoices and payments, a sum
would be read as what is owed (`SC-ADM-023`). It is offered only where the installation keeps a
journal of charges (`SC-ADM-015`), only the platform administrator reaches it (`SC-ADM-001`), and it
reads past the tenants' row-level policy the way the administration does (`SC-SEC-003`). Once the
subscriber's record exists (`SC-ADM-021`), the account is part of it.

_Source:_ #276 · #318

### SC-ADM-029 — Locking tenants out and letting them back in needs the second factor in the administration

🟢 🔒 Like suspending a tenant (`SC-SEC-013`), the route checks it itself, and the shipped
administration asks for the code and for a confirmation that says every tenant will be locked out.
The command line cannot ask a deploy script for a code: it takes the operator's identity and, against
production, a confirmation a script gives with `--yes`, and it records the action like every other
(`SC-AUD-001`). Announcing, moving and cancelling a window lock nobody out and need neither.

_Source:_ #329

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/maintenance-cli-flow.test.js`
    - what a writing command asks of the operator
        - an identity and the production confirmation — and no second factor
        - reading the status asks for nothing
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
- `packages/ui-vue/tests/use-maintenance.test.js`
    - locking from the administration
        - asks for a confirmation that says every tenant is locked out, then for the code
        - a declined confirmation sends nothing and asks for no code
        - a cancelled code sends nothing
        - a lock that already held is said as such, not as a new lock
        - a refused lock is reported, and nothing claims it held
        - unlocking asks again, and says when there was nothing to unlock

<!-- END proof -->

### SC-ADM-030 — While tenants are locked out, every page of the administration says so

🟢 With the moment the lock began and the announced end, and louder once that end has passed, so an
operator who forgot to unlock is told wherever they are in the administration.

_Source:_ #329

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/maintenance-page-and-lock-banner.test.ts`
    - the lock strip in the administration’s shell
        - while tenants are locked out, the shell says so, with a way to the page
        - past the announced end it asks the operator to unlock
        - an announced window, or nothing, shows no strip
        - an installation that keeps no windows is not asked about them
- `packages/ui-vue/tests/e2e/consumer-shell-header.spec.ts`
    - what the shell says stands clear of the header and the page, at ${width}px
- `packages/ui-vue/tests/use-maintenance.test.js`
    - the shell asking whether tenants are locked out
        - knows a lock at once, and asks again every interval
        - an announced window is no lock
        - stops asking when the shell unmounts
        - asks nothing where the installation keeps no windows
        - a failed read keeps what it knew rather than hiding the lock

<!-- END proof -->

### SC-ADM-031 — A deleted add-on is called deleted, so retiring names one thing

🟢 The administration labels a deleted add-on, and the filter for it, "Deleted". "Retired" is what
an add-on version is when it is retired for the bookings on it (`SC-BUN-038`), and one word naming
two things would leave an operator guessing which happened.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/an-operator-retires-an-add-on-version.test.ts`
    - a deleted add-on
        - reads "Deleted", in its row and in the status filter

<!-- END proof -->

### SC-ADM-032 — The operator reads a subscriber's history, with who, when and why

🔵 _(Superseded on 2026-10-25 by `SC-ADM-038`.)_ Beside the subscriber on the tenant's page, the
latest first: each correction of its legal identity with the values before and after, each change of
its country or business status, and each check of its VAT number with what the service found and
whether it counts now — each with when, who made it and why, where it says. A change of the number
is named once, as the correction it was. The history is read from the records the corrections write,
so it shows what is kept rather than a second log (`SC-SUB-017`, `SC-PRIC-043`).

_Source:_ #331 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-ADM-033 — The operator reconciles what no credit matched, and closes each case with a note

🔵 _(Superseded on 2026-10-25 by `SC-ADM-039`.)_ 💰 The part of a refund that no credit takes, and the
part of a reversal that meets a credit already refunded or paid out (`SC-PRIC-084`), each become a
case to reconcile, once however often the gateway reports it. The cases stand on a list of their own
in the administration — with the subscriber, the payment and the gateway's reference, the amount and
when it was recorded — and on the subscriber's tenant page among its open cases, beside its invoices
with what each still owes and its credits. The operator closes a case with a note, behind the second
factor, and the audit log records who closed it, when and why; a closed case stays readable. A
refund that fails or is canceled, and a reversal the gateway takes back (`SC-PRIC-086`), close the
cases they opened, saying so.

_Source:_ #333 (decided 2026-10-14)

### SC-ADM-034 — Each invoice on the tenant page says what it corrects and what cancelled it

🔵 _(Superseded on 2026-10-25 by `SC-ADM-040`.)_ 💰 Each invoice on the subscriber's tenant page
names, by the numbers on the documents, the invoice it corrects — a cancellation invoice the one it
cancels, a replacement the one it replaces — and the cancellation invoice that cancelled it; a
replacement cancelled in turn says both. The operator is offered the cancellation at an invoice that
stands and is no cancellation invoice (`SC-PRIC-095`), where the platform serves it (`SC-ADM-015`).
Before the second factor, the dialog shows what the server says the cancellation will write, and a
cancellation whose figures changed since is refused with the new ones to confirm (`SC-UI-017`).

_Source:_ #334 (decided 2026-10-20)

### SC-ADM-035 — The operator says, line by line, what of a cancelled invoice is still owed

🟢 💰 The cancel dialog lists every line of the invoice with what its charge stands at, a correction
an earlier cancellation wrote included, and offers at each line whose charge asks for something:
owed, not owed, or owed at an amount below what it stands at. A discount, a credit and a correction
offer nothing and say so — a discount follows what it reduced (`SC-PRIC-143`). The lines offered
are the lines the cancellation accepts, because the server says which by the rule it settles them
by. The preview shows each line that moves, from what to what, and the replacement's lines, a
correction naming the line it corrects. The command line takes the same with
`--line <position>=not-owed` or `--line <position>=<amount>`, the amount with a dot and at most two
decimals.

_Source:_ #334 (decided 2026-10-22)

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/invoice-cancel-cli-flow.test.js`
    - the preview is the command, and the cancellation the second one
        - passes each line on by its position, not owed as nothing and an amount as typed
    - what the command refuses
        - a line whose amount takes a comma, saying to use a dot rather than guessing
    - the commands
        - print each line that moves from what to what, and the replacement’s lines with what each
          correction corrects
- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - the invoice the cancel dialog reads
        - names each line with what it stands at, and the charge’s line alone may be corrected
        - of a replacement, says what an earlier cancellation lowered each charge to
        - offers exactly the lines the cancellation accepts
        - of an invoice there is not is refused as none
- `packages/ui-vue/tests/an-operator-cancels-an-invoice.test.js`
    - what of each line the operator says is owed
        - names a line not owed as nothing owed, one owed in part with its amount, and leaves one
          owed out
        - names no lines where every line is owed
        - with ${what}: ${askable ? 'asked about' : 'not asked about yet'}
        - ${what} offers no choice, and says why: ${why}
    - the subscribers descriptor
        - reads the invoice with its lines, by its id escaped
    - cancelling an invoice
        - asks nothing while a line owed in part says no amount
        - sends the lines the operator named with the request it previews
    - the lines the dialog offers
        - are read when it opens
        - of another invoice replace the first one’s at once, and are read for it
        - go when it closes
        - that fail to load say so, and are read again on retry
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - the lines of an invoice cancelled from the subscriber’s record
        - offer a choice at the line the server says may be corrected, and say why at the others
        - name each choice after its line, and say which option is chosen
        - owed in part ask for the amount before the preview, and send it
        - not owed send nothing owed, and owed again send nothing of the line
        - in the preview, show each line that moves from what to what, and the replacement’s lines
          with what each correction corrects
        - that fail to load say so, offer to read them again, and leave the rest of the dialog
          working

<!-- END proof -->

### SC-ADM-036 — An operator finds a subscriber by its number, name or VAT number, tenant or not

🟢 🔒 The administration lists every subscriber, the latest customer number first, and finds one by
its customer number — behind the prefix typed, in any case, or behind any prefix where none is typed
—, by a part of its legal name in any case and with every character taken literally, or by its VAT
number however it is spaced; a filter shows only those whose every tenant link is closed. A
subscriber's record is reached by the subscriber itself rather than through its tenant, so it stays
where it is once the tenant is gone (`SC-ADM-021`). The record names every tenant the subscriber was
linked to, the live one first and then the earlier ones, the latest first, with when each link began
and ended, and leads to the tenant's page where the application still has the tenant. Where a link
is still open and the application no longer has its tenant, the record says so instead of reading
the link as ended: a link ends when the tenant's deletion closes it (`SC-PRIV-027`), and a tenant
the application soft-deleted can come back. Only the platform administrator reaches the list and the
record (`SC-ADM-001`), and both read past the tenants' row-level policy the way the administration
does (`SC-SEC-022`).

_Source:_ #335 (decided 2026-10-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/admin-resources-mapping.test.js`
    - an app that calls everything something else
        - the tenants a subscriber names are read in one question, a soft-deleted one included
- `packages/core/tests/a-search-reads-what-a-caller-gives.test.js`
    - the terms a search matches
        - ${JSON.stringify(blank)} asks for every subscriber
        - a name is matched as typed, trimmed, and names no customer number
        - ${JSON.stringify(typed)} names the number ${customerNumber.sequence} behind
          ${customerNumber.prefix ?? 'any prefix'}
        - ${why} names no customer number
        - the largest number a store counts to is a number, the next one is none
        - a VAT number typed in one piece names no customer number past what a store counts to
        - a VAT number is matched as a subscriber keeps it: without blanks, dots and hyphens, in
          capitals
        - a line of blanks around a word takes no longer to read than the word
    - the tenant links a record lists
        - the live one first, then the closed ones, the latest closed first
        - two closed at the same moment go by when each was made, then by the tenant
        - leaves the list it was given as it was
- `packages/nest/tests/an-operator-finds-a-subscriber.test.js`
    - the list of subscribers
        - is every subscriber, the latest customer number first, each with the tenant it is live for
        - is searched by a legal name, a customer number or a VAT number
        - names a live tenant the application no longer has by its id alone
        - narrowed to those without a live tenant, is the ones whose every link is closed
        - is read a page at a time, the next one named by the last subscriber on it
        - is read outside the tenants' row-level policy, the tenants named in one question
    - the head of a subscriber's record
        - is its master data with its invoice email, its standing, and the tenant it is live for
        - names a tenant whose link was closed, with when
        - says when the application no longer has a tenant whose link is still open
        - of a subscriber there is not is refused, by code
        - is read outside the tenants' row-level policy
- `packages/ui-vue/tests/component/an-operator-finds-a-subscriber.test.ts`
    - the list of subscribers
        - names each subscriber, leads into its record, and says which tenant it is live for
        - asks again for what the operator types, and for those without a tenant
        - marks a subscriber joined into another with the one it was joined into
        - with nobody matching, says so
        - offers the next page where there is one, and reads it after the last subscriber
        - a list that fails to load says so
    - the head of a subscriber's record
        - names the subscriber, its master data with its invoice email, and its live tenant
        - names a tenant whose link was closed, from when until when
        - warns where the application no longer has a tenant whose link is still open
        - says so where the subscriber is linked to no tenant
        - a record that fails to load says so, and shows none of its sections
- `packages/ui-vue/tests/subscriber-record-resource.test.js`
    - subscribersResource.list
        - asks for ${what}
        - an answer with no body is an error, not a list with nobody on it
- `packages/ui-vue/tests/use-subscribers.test.js`
    - useSubscribers
        - reads every subscriber at once
        - a search typed reads the list again from its first page
        - narrowed to those without a live tenant, asks for exactly those
        - the next page is added after the last subscriber read
        - a page read for a search no longer asked is dropped
        - a page on its way when the list is read again is dropped
        - two calls for the next page add it once
        - a next page that fails after the list was read again is not that list’s error
        - a next page that fails is shown as the list’s error, not thrown
    - useSubscriberRecord
        - where subscribers are served, the record is read for the subscriber on screen
        - with ${label}, nothing is asked
        - without a subscriber, nothing is asked

<!-- END proof -->

### SC-ADM-037 — An operator reads a subscriber's charges in its record

🔵 _(Superseded on 2026-12-24 by `SC-ADM-074`.)_ 🔒 The subscriber's record shows the charges of its
account, newest first, whichever subscription and tenant each arose under: each with the title its
contract line had when the contract was concluded, its period, what made it arise, when it became
due, and its net amount in its currency. The section names whose account it is, by customer number
and legal name. It is read only and shows no total: a sum of charges would be read as what is owed
(`SC-ADM-066`). It is offered only where the installation keeps a journal of charges (`SC-ADM-015`),
only the platform administrator reaches it (`SC-ADM-001`), and it reads past the tenants' row-level
policy the way the administration does (`SC-SEC-022`).

_Source:_ #276 · #318 · #335 (decided 2026-10-25)

### SC-ADM-074 — An operator reads a subscriber's charges in its record, each called what it was for

🟢 🔒 The subscriber's record shows the charges of its account, newest first, whichever subscription
and tenant each arose under: each with the title its contract line had when the contract was
concluded, its period, what made it arise, when it became due, and its net amount in its currency. A
discount of which one part was over by then is called what it took off in that period, as on its
invoice (`SC-PRIC-140`): beside a promotion for three months, a code for one is named in the first
month alone. The section names whose account it is, by customer number and legal name. It is read
only and shows no total: a sum of charges would be read as what is owed (`SC-ADM-066`). It is
offered only where the installation keeps a journal of charges (`SC-ADM-015`), only the platform
administrator reaches it (`SC-ADM-001`), and it reads past the tenants' row-level policy the way the
administration does (`SC-SEC-022`).

_Source:_ #276 · #318 · #335 (decided 2026-10-25) · #339 (decided 2026-12-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-discount-line-names-what-it-takes-off.test.js`
    - the account of a subscriber
        - calls each tenant its own discount, where two took the same offer
- `packages/nest/tests/an-operator-reads-a-subscribers-account.test.js`
    - the operator reads a subscriber's account
        - newest first, and within one due date the plan, then its add-ons, then its discounts
        - each charge as the journal holds it, its dates as the wire carries them
        - a charge under a superseded contract keeps the title that contract gave it
        - a charge whose contract line cannot be read is shown without a title
        - names whose account it is by customer number and legal name
        - of a subscriber there is not is refused, by code
        - keeps its charges once the subscription they arose under is gone
    - two charges due at the same moment
        - the one for the later period comes first
    - the account is served in the subscriber's record
        - with a journal and the tenants, the route answers and the manifest announces it
        - an unknown subscriber is answered as not found, by code
        - the subscriber is found and its journal read outside the tenants' row-level policy
        - the journal the route reads is the one the platform writes to, built once
        - without ${without}, neither the route nor the capability exists
    - mounted by hand
        - without the bypass port, it refuses to start rather than read in a tenant scope
        - with it, it starts
- `packages/ui-vue/tests/component/subscriber-record-shows-the-account.test.ts`
    - the subscriber's record shows its account
        - moving to another subscriber shows nothing of the first one's account while the next one's
          is read
        - whose account it is, and each charge in the order the platform serves them
        - an amount is shown in the currency it was charged in
        - a subscriber without charges says so
        - a read that fails says so, and a retry asks again
        - without the capability, nothing is asked and no section is shown
- `packages/ui-vue/tests/subscriber-charges-resource.test.js`
    - subscribersResource.charges
        - asks for the subscriber's charges, with its id escaped
        - an answer with no account is an error, not an account with no charges
- `packages/ui-vue/tests/use-subscriber-account.test.js`
    - useSubscriberAccount
        - where the manifest announces the account, it is read for the subscriber
        - with ${label}, nothing is asked and nothing is shown
        - a manifest that arrives later brings the account with it
        - another subscriber is another account
        - without a subscriber, nothing is asked
        - a read that fails leaves an error and no account

<!-- END proof -->

### SC-ADM-038 — The operator reads a subscriber's history in its record, with who, when and why

🟢 In the subscriber's record, the latest first: each correction of its legal identity with the
values before and after, each change of its country or business status, and each check of its VAT
number with what the service found and whether it counts now — each with when, who made it and why,
where it says. A change of the number is named once, as the correction it was. The history is read
from the records the corrections write, so it shows what is kept rather than a second log
(`SC-SUB-017`, `SC-PRIC-043`).

_Source:_ #331 · #335 (decided 2026-10-25) · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-corrects-a-subscriber-in-the-administration.test.js`
    - the subscriber's history
        - names each correction, change and check once, the latest first, with who and why
        - of a subscriber there is not is refused, by code
- `packages/ui-vue/tests/component/an-operator-corrects-the-subscriber.test.ts`
    - the operator corrects the subscriber in its record
        - offers the corrections, and a check where a tax adapter decides and a number is held
        - offers no check where no tax adapter names a service
        - without the capability, nothing is offered and no history is shown
        - a correction is sent only once something changed and a reason is given, with the second
          factor
        - each field of the identity stops where the platform would refuse it
        - stepping back from the second factor sends nothing and keeps the form
        - moving to another subscriber closes an open dialog and shows nothing of the first one
          while the next one is read
        - the next subscriber read and its history not yet: none of the first one's history is shown
        - a "${label}" dialog left open does not open again for the next subscriber once it is read
        - while the subscriber is read again after a correction, its actions wait for it
        - a check is asked without the second factor
        - the history lists each correction and check with what it changed, why and by whom
    - the subscriber section on its own
        - closes a "${label}" dialog once ${next ? 'another subscriber' : 'none'} is shown

<!-- END proof -->

### SC-ADM-039 — The operator reconciles what no credit matched, and finds each case in the record

🟢 💰 The part of a refund that no credit takes, and the part of a reversal that meets a credit
already refunded or paid out (`SC-PRIC-084`), each become a case to reconcile, once however often
the gateway reports it. The cases stand on a list of their own in the administration — with the
subscriber, the payment and the gateway's reference, the amount and when it was recorded — and in
the subscriber's record among its open cases, beside its invoices with what each still owes and its
credits. The operator closes a case with a note, behind the second factor, and the audit log records
who closed it, when and why; a closed case stays readable. A refund that fails or is canceled, and a
reversal the gateway takes back (`SC-PRIC-086`), close the cases they opened, saying so.

_Source:_ #333 (decided 2026-10-14) · #335 (decided 2026-10-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/a-reversal-takes-its-turn-in-statements.test.js`
    - a reversal
        - takes the turn of every invoice its payment settles, in one order, then the credits, then
          its own row
        - of a payment this installation does not hold, holds and writes nothing
        - in another currency than its payment, is refused before anything is held
        - held under its reference against another payment, is refused
        - is found by its id, and none by another
    - the cases to reconcile
        - the open ones are read the oldest first, a page at a time, for one subscriber where named
        - the closed ones are read without a cursor in one statement
        - one is closed only where it is still open, and one closed before or unknown is answered as
          such
    - what the credits and invoices read
        - what each invoice owes is read in three statements, and nothing is asked for none
        - the accounts holding credits are asked with the kinds that give back
- `packages/adapter-prisma/tests/a-reversal-is-written-in-its-payments-turn.test.js`
    - a reversal
        - takes the turn of every invoice its payment settles, in one order, then the credits, then
          its own row
        - takes the open credit first, then opens the invoice, and writes its totals on its row
        - reported again unchanged, writes nothing but the row it skips
        - grown since the last report, writes only what grew
        - meeting a credit already paid out and going beyond the payment, opens one case
        - takes a credit another payment for the same invoice left before it opens the invoice
        - of a payment this installation does not hold, writes nothing
        - in another currency than its payment, is refused before anything is held
        - held under its reference against another payment, is refused
    - a reversal given back
        - in full, gives back what it took of the credit, settles the invoice again, and only once
        - closes the case it opened first, as SaaSiCat and saying why
        - after the invoice was paid again, leaves what it no longer owes as a credit from the
          reversal
    - the cases to reconcile
        - are read open or closed, the oldest first, a page after the case it names
        - one is closed with the operator’s note once, and an unknown one is answered as such
        - a refund’s part no credit takes opens one, once, and its failure closes it
    - what the credits and invoices read
        - what each invoice owes is read in three statements, and nothing is asked for none
        - a reversal is found by its id, and none by another
        - the accounts holding credits are asked with the kinds that give back, and read as texts
        - an invoice that owes less than nothing becomes a credit of its own, once
- `packages/core/tests/a-reversal-takes-a-payment-back.test.js`
    - a case to reconcile
        - is opened about exactly what its kind says, open and without a note
        - reads back closed with a note, by the operator or by SaaSiCat
        - ${why} stops the read
- `packages/nest/tests/a-payment-is-recorded-and-a-credit-paid-out.test.js`
    - a refund the operator made in the gateway
        - beyond what the subscriber is owed is recorded, and what matches nothing is a case to
          reconcile, audited
- `packages/nest/tests/a-reversal-reopens-an-invoice.test.js`
    - a reversal the gateway reports
        - that meets a credit already refunded opens a case, audited for the operator
    - a reversal the gateway gives back
        - closes the cases it opened, audited as closed because the money came back
- `packages/nest/tests/an-operator-reconciles-what-matched-nothing.test.js`
    - the cases to reconcile
        - are listed open, the oldest first, with whom and what each is about
        - are read a page at a time, the next one named
        - are closed with the note, trimmed, by the operator who closed it
        - closed once: a second close is refused, and nothing is written
        - a case closed already is named by the day it was closed on in the installation’s zone
    - a subscriber's payments
        - are its invoices, the latest first, with what each still owes, and its open cases alone
        - of a subscriber there is not are refused, by code
- `packages/ui-vue/tests/component/an-operator-reconciles-what-matched-nothing.test.ts`
    - the reconciliation page
        - lists the open cases with whom and what each is about
        - with nothing open, says so
        - closes a case with its note behind the second factor
        - offers no closing without the capability to close
        - the closed cases show the note, and who closed one where SaaSiCat did
    - the subscriber's payments in its record
        - shows the invoices with what each still owes, and the open cases
        - are not asked for where the platform does not serve them
        - a credit a reversal given back left names the reversal
- `packages/ui-vue/tests/reconciliation.test.js`
    - reconciliationResource
        - has the two operations the cases below drive, and no other
        - cases asks for the state, and continues after a case where one is named
        - close posts the note against the case, escaped, with the second factor
    - subscribersResource.payments
        - asks for the subscriber's payments, with its id escaped
    - the list of cases
        - reads the open cases when the page opens, and the next page when asked
        - switching to the closed cases reads them from the first page, dropping what was added
        - a page that fails to load is shown as the list's error, not thrown
        - closes a case with its note behind the second factor, and reads the list again
        - a cancelled code closes nothing
    - a subscriber's payments
        - are read where the manifest announces them, and not otherwise

<!-- END proof -->

### SC-ADM-040 — Each invoice in the subscriber's record says what it corrects and what cancelled it

🟢 💰 Each invoice in the subscriber's record names, by the numbers on the documents, the invoice it
corrects — a cancellation invoice the one it cancels, a replacement the one it replaces — and the
cancellation invoice that cancelled it; a replacement cancelled in turn says both. The operator is
offered the cancellation at an invoice that stands and is no cancellation invoice (`SC-PRIC-143`),
where the platform serves it (`SC-ADM-015`). Before the second factor, the dialog shows what the
server says the cancellation will write, and a cancellation whose figures changed since is refused
with the new ones to confirm (`SC-UI-017`).

_Source:_ #334 (decided 2026-10-20) · #335 (decided 2026-10-25)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - the invoices in the subscriber’s record after a cancellation
        - say which is cancelled, which cancels it and which replaces it, and nothing of the rest
- `packages/ui-vue/tests/an-operator-cancels-an-invoice.test.js`
    - the invoices a cancellation is offered at
        - ${what}: ${offered ? 'offered' : 'not offered'}
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - the invoices in the subscriber’s record
        - say what each stands in relation to, and offer cancelling only where one stands
        - offer no cancelling where the platform does not serve it

<!-- END proof -->

### SC-ADM-041 — The record shows every contract as it was concluded, and how one followed another

🟢 💰 Each contract in a subscriber's record shows what was frozen when it was written — its plan,
add-ons and discounts with their titles, descriptions, quantities, prices, tax, features, quotas and
minimum terms, its terms version and notice period — and never what today's catalogue says. The
contracts of each tenant stand in a timeline by their start, each naming what it changed against the
one in force before it: concluded, the plan upgraded or downgraded by its net price per month or
changed at the same price, add-ons added or removed, frozen anew, or cancelled; a contract
superseded before it began is shown as never in force. A day picked marks the contracts in force on
it, read in the installation's time zone. Each line names where it came from and whether that source
is still in the catalogue, was removed from it, or is gone, and leads to the catalogue only where it
still is. A contract names the invoices issued under it. Where its archived confirmation no longer
matches the checksum recorded when it was rendered, the contract says so and offers no download of
it. A contract is read through its subscriber: one that is another subscriber's is refused as one
that does not exist.

_Source:_ #335 (decided 2026-10-26) · #43

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-contract-reads-as-it-was-frozen.test.js`
    - what a contract changed against the one before it
        - the first contract of a tenant is concluded, not changed
        - ${why} is ${expected ?? 'no change of plan'}
        - a plan on one side only is a change of plan; none on either is none
        - names the add-ons added and the ones removed, by their key
        - an add-on at another version is neither added nor removed
        - the same plan and add-ons written anew is frozen anew, at the price it says
        - the price compares per year, so a yearly contract at the same price per month is unchanged
        - the last contract of a tenant that ends is cancelled; one open-ended or superseded is not
        - a contract never in force is not what the next one changed, and is not cancelled
        - a cancellation that lands where a scheduled change was to begin is said at the contract it
          ended
        - each tenant has a timeline of its own, ordered by start and then by when written
    - a contract as the list shows it
        - reads its days in the installation’s zone, across midnight
        - an end at midnight leaves the day before as its last day
        - one never in force has no last day and says so
        - names its plan and add-ons as frozen, and the latest minimum term of its lines
        - names the operation its confirmation was made in once it is, and none before
        - lists the one written last first
    - the lines of a contract
        - read the plan, then the add-ons, then the discounts, each kind in the contract’s order
        - a discount names no source, and the catalogue is not asked about it
        - the day the price of a plan holds from › ${when} the contract began: ${expected ? 'named
          on its plan line alone' : 'not named'}
        - the day the price of a plan holds from › is not named where the line names none, or
          nothing that is a date
        - hand out copies of what the contract froze
    - where a line’s source stands in today’s catalogue
        - is in the catalogue, removed from it, or deleted
    - the invoices issued under a contract
        - are only the contract’s, the latest issue day first, and of one day by number
        - name one issued in a test operation as one, and one issued live as live
- `packages/nest/tests/a-contract-is-confirmed.test.js`
    - a contract’s dossier
        - is the contract as it was frozen, each line with where it came from, and the invoices
          issued under it
        - says when its archived confirmation no longer matches, and writes that to the audit log
          once
        - is waiting while its confirmation is due and not archived, and not due for one written
          before
        - without a catalogue to ask, no line says where it came from
        - of another subscriber’s contract is refused as one that does not exist, as are an unknown
          one and an unknown subscriber
    - the operator’s download of a confirmation
        - serves a contract’s dossier in its record, read outside any row policy, each line with
          where the platform’s catalogue has it
        - starts where the catalogue’s repositories need what only the catalogue is given, and asks
          them there
- `packages/ui-vue/tests/a-contract-timeline-reads-per-tenant.test.js`
    - the timelines of a subscriber’s contracts
        - are one per tenant, in the order the record names the tenants, the latest start first
        - of two contracts that start together, the one written later comes first
    - a contract in force on a day
        - ${day} is ${expected ? 'in' : 'outside'} 2026-01-05 – 2026-01-31
        - one open-ended is in force on every day from its first
        - one never in force is in force on no day, its first included
    - what a contract changed, as the timeline says it
        - in order: concluded or the plan, the add-ons, frozen anew, cancelled
        - frozen anew says whether the price moved
        - the first contract is concluded
    - the lines a filter keeps
        - are every line while nothing is typed
        - are those with a feature or a quota holding the text, in any case
        - take the text as it is, a character a pattern would read otherwise included
    - a standard page the manifest serves
        - is enabled, and given the capability it names
        - is not one disabled, one without its capability, or one the manifest does not name
    - useContractDossier
        - reads nothing until a contract is opened, then the one opened
        - opening the one open closes it; opening another reads that one
        - another subscriber finds nothing open, and asks nothing about the contract of the one
          before
    - useCopyText
        - writes the text and says it did
        - writes a password and says so without it, where the clipboard refuses likewise
        - a clipboard that refuses, or none at all, is said rather than thrown
- `packages/ui-vue/tests/component/subscriber-record-shows-the-contracts.test.ts`
    - the subscriber's record shows its contracts
        - one timeline per tenant, the latest start first, each naming what it changed and where its
          confirmation stands
        - writes the days of contracts and invoices in German as German does
        - marks the contracts in force on a day picked, and says so when none was
        - a contract superseded before it began says it was never in force, and is marked on no day
        - a contract ended as it began, its subscription over before it, says why it was never in
          force
        - opens the contract its address names, and brings it into view
        - brings the contract its address names into view when the record answers after the
          contracts
        - brings the contract its address names into view once, however often the record and its
          contracts are read again
        - brings the contract into view where it shows only on a later read
        - says when a contract was concluded and until when its minimum term runs as the
          installation’s days
        - names a notice period of %i as a length
        - names the day the plan’s price holds from on its line, in the installation’s zone, and on
          no other
        - opens a contract into what it froze: its lines with where each came from, its invoices and
          its ids
        - leads to the catalogue, and back to the list, where the shell put those pages
        - leads to no catalogue page the platform does not serve
        - shows each line’s features and quotas, and filters the lines by them
        - copies an id, and says whether the browser let it
        - a confirmation that no longer matches its checksum is said at the contract, and not
          offered
        - a confirmation not archived yet, or not due, is said and not offered
        - a contract superseded before it began and before it was confirmed points to its successor
          for the confirmation
        - downloads an intact confirmation under the name it was archived with
        - a confirmation and an invoice made in a test operation are named a test, and live ones as
          before
        - a download that fails says so, and saves nothing
        - a contract that fails to load says so
        - opening another contract closes the first, and reads the one opened
        - nothing of them where the platform does not serve them
- `packages/ui-vue/tests/subscriber-record-resource.test.js`
    - subscribersResource.contract
        - asks for one of the subscriber's contracts by both ids, each escaped
        - an answer with no body is an error

<!-- END proof -->

### SC-ADM-042 — An operator lists the invoices of chosen months, summed per tax treatment and rate

🟢 💰 The register lists every invoice issued in the months asked for — the current month in the
installation's time zone where none is, one month alone where only one is, and never more than
twelve at a time, so one read stays bounded; a longer stretch is read a year at a time —, whichever
subscriber and tenant it was for, a tenant deleted since included. It lists them by issue date and
then by number, cancellation invoices and replacements among them, fifty to a page. Each names its
number, its date, what it corrects and the cancellation invoice that cancelled it however much
later, the subscriber as the invoice names it with the way into its record, its net, tax and gross,
and whether its document is archived or still awaited (`SC-PRIC-033`). Beside the list stand the
sums of each month per currency, tax treatment and rate — net, tax and gross —, a month without
invoices saying so, and the sums of the whole span: two invoices at 0 %, one exempt and one under
the reverse charge, are two sums, two currencies are never added together, and a cancellation
invoice takes off, in the month it was issued, what the invoice it cancels added in its own. Months
that cannot be read — the second before the first, more than twelve — are refused with a code of
their own and said before anything is asked. An invoice that stands is cancelled from its row as
from the subscriber's record (`SC-ADM-020`, `SC-ADM-035`), and on the command line by its number
alone, a tenant named beside it only refusing an invoice issued for another tenant. Only the
platform administrator reaches the register (`SC-ADM-001`), and it reads past the tenants' row-level
policy the way the administration does (`SC-SEC-022`).

_Source:_ #335 (decided 2026-10-26) · #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/invoice-cancel-cli-flow.test.js`
    - the invoice the command names
        - is named by its number alone, an invoice of a tenant deleted since included, and no tenant
          is read
        - with --tenant, is cancelled where it was issued for that tenant
        - with --tenant, is refused where it was issued for another tenant, asking no second factor
          and cancelling nothing
- `packages/core/tests/the-register-adds-up-its-months.test.js`
    - the months a view spans
        - ${JSON.stringify(asked)} spans ${from} to ${until}
        - the current month is the one today falls on, from its first day to its last
        - a span across the turn of the year lists December before January
        - ${month} ends on ${last}
        - ${INVOICE_REGISTER_MAX_MONTHS} months are one view
        - one month more is refused, naming how many were asked
        - a span of centuries is refused as one more month is
        - ${from} to ${until} is refused as reversed
        - ${JSON.stringify(text)} is no month to span
    - what a month is
        - ${JSON.stringify(text)} ${month ? 'is' : 'is not'} one
    - what the invoices add up to
        - every month of the span is there, one without invoices with no sums
        - an invoice adds to its month and to the span, its gross its net plus its tax
        - two rates are two sums, the lower rate first
        - 0 % exempt and 0 % under the reverse charge are reported apart, in the order the
          treatments are named
        - a cancellation takes off in its own month what the invoice it cancels added in its month
        - a month a cancellation empties keeps its sum at nothing rather than dropping it
        - two currencies are never added together
        - amounts are added in whole cents, as an advisor adds them
        - an invoice dated outside the span is refused rather than left out
- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - the invoice an operator names by its number
        - is the invoice under that number with the tenant it was issued for, and none for a number
          none carries
- `packages/nest/tests/an-operator-reads-the-invoice-register.test.js`
    - a page of the register
        - is every invoice of the months asked for, whichever tenant it was for, by issue date and
          then number
        - names each invoice’s subscriber as it names itself, the way into its record, and its
          amounts
        - names what was written off of each invoice, read outside the tenants’ row-level policy
        - names an invoice issued in a test operation as one, and one issued live as live
        - says whose document is archived, and which cancellation invoice cancelled an invoice,
          however much later
        - holds ${INVOICE_REGISTER_PAGE_SIZE} invoices, and the next one continues after its last
        - is the current month in the installation’s zone where no month is asked for
        - is read outside the tenants' row-level policy
    - the totals of the register
        - are the months asked for, per rate, a cancellation taking off in its own month
    - the months the register refuses
        - ${why}, with its code and no read, for the page and the totals
    - what the register takes
        - two months and an invoice to continue after, and nothing else
        - refuses ${why} at ${route}
    - where the register is served
        - beside the invoices’ documents, its page announced under invoices.read
        - nowhere the administration shows no tenants, or no invoices are issued
- `packages/ui-vue/tests/component/an-operator-reads-the-invoice-register.test.ts`
    - the register of invoices
        - reads the platform’s current month once, and shows the months it answered
        - adds up each month per treatment and rate, and the whole span beneath
        - names the months in words of the interface’s language
        - lists each invoice with how it stands, its subscriber and amounts, and whether its
          document is archived
        - leads into a subscriber’s record wherever the shell put the subscribers
        - asks again for the months picked, and refuses months it cannot read without asking
        - names an invoice issued in a test operation a test, in words beside its number and in its
          download, and one issued live as before
        - says so where no invoice was issued in the months
        - offers cancelling where an invoice stands and the platform serves it, and nowhere else
        - offers no cancelling of an invoice of which something stands written off
    - an invoice cancelled from the register
        - reads the subscriber’s record each time the dialog opens, for the same subscriber too
        - reads its subscriber’s record for the dialog, is confirmed behind the second factor, and
          the register read again
    - the invoices exported for a tax advisor
        - downloads the months the register shows, as of five minutes ago in the screen’s language
        - as of the moment and in the language picked, and starts again from five minutes ago when
          opened again
        - refused, says why in the dialog, which stays open, and saves nothing
        - is not offered for months the register cannot read
- `packages/ui-vue/tests/invoice-register-resource.test.js`
    - the register’s requests
        - every operation the descriptor declares is pinned here
        - a page of ${JSON.stringify(request)} asks ${url}
        - the totals of ${JSON.stringify(months)} ask ${url}, never after an invoice
    - the export’s request
        - of ${JSON.stringify(query)} asks ${url} for its bytes, never after an invoice
- `packages/ui-vue/tests/use-invoice-register.test.js`
    - useInvoiceRegister
        - reads the platform’s current month at once, page and totals, and shows the months it
          answered
        - showing the months it answered is no change of what is asked, and reads nothing again
        - months picked are read anew, page and totals, from the first page
        - ${why} is said in the platform’s words, its months in words, before anything is asked
        - ${JSON.stringify(typed)} is no month, and nothing is asked for it
        - back from refused months to the ones read before, reads them again
        - the next page is added after the last invoice read
        - a page whose months were left while it was on its way is dropped
        - months typed while the first answer is on its way are not overwritten by it
        - the months a stale answer named are read when they are picked, not taken as shown
        - back to the months on screen while others are on their way, reads them again and drops the
          others
        - a failure of the totals is the register’s failure, and a reload clears it
    - useCancellationParty
        - reads nothing until an invoice names a subscriber, then that subscriber’s record
    - invoiceStandingOf
        - ${why} reads ${JSON.stringify(standing)}

<!-- END proof -->

### SC-ADM-043 — An operator exports the invoice register for a tax advisor

🟢 💰 The export of the register (`SC-ADM-042`) is machine-readable:
each line with its tax treatment and rate (`SC-PRIC-038`), the payments and reversals against each
invoice, the cancellation and replacement each names, and each document's checksum (`SC-AUD-019`).
Every export names the moment it is as of, and every payment, reversal, cancellation and replacement
in it carries the moment it was recorded. The same period as of the same moment gives the same rows
every time it is taken, so a hand-over to a tax advisor can be repeated and compared; as of a later
moment, the export shows what was recorded since, such as a payment confirmed or an invoice
cancelled after a period ended, rather than silently changing a row.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #335

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-export-is-what-was-recorded-by-its-moment.test.js`
    - the moment an export is as of
        - is five minutes before the request where none is asked for, to the whole second
        - is the one asked for on a clock of the installation’s zone, up to that latest moment
        - is refused a second after that latest moment, naming both
        - that is no day and time is refused rather than guessed
        - ${asked} in Berlin, where the clock goes back or forward that night, is ${first}
        - five minutes back in the hour the clock shows twice is the first time it showed it, so the
          manifest’s moment asked again is the same
        - that a clock shows twice is the first of the two, and one it skips the moment it jumps to
        - ${text} is ${is ? '' : 'not '}a day and a time
    - the schema an export is published under
        - names the tax treatments, settlement kinds and languages core writes, no more
        - names the operations an installation issues its invoices in, no more
        - names the kinds and occasions of the entries core writes, no more, and never who wrote one
        - names the format version core writes, in the export and in its manifest
        - takes a day and a month in the shapes core reads them
    - an export as of a moment
        - holds the invoices issued by then, by issue date and number, each with its party and
          treatment
        - names the operation each invoice was issued in, a test one as a test
        - holds the settlements recorded by then, the period over too, and none recorded later
        - names a cancellation recorded by then, its invoice issued after the period too, and none
          recorded later
        - names what a cancellation invoice and a replacement correct, and the cancellation a moved
          settlement came from
        - names a document’s checksum where the archive confirmed it by then, and none where later
          or never
        - lists each invoice’s lines by position with the invoice’s treatment, and a settlement for
          no listed invoice not at all
        - holds what was recorded at the moment itself, and nothing a millisecond after it
        - lists the settlements by invoice, then by when each was recorded, then by id
        - is the same however the store happened to hand the settlements
    - the settlements a store reads for an export
        - carry the payment each settles from and the reversal it records
        - stop the read where the store did not bring a settlement’s payment or reversal
    - the files an export is written to
        - are the four tables and export.json, in that order
        - in ${locale}: separated by ${delimiter}, amounts as ${amount}, a byte order mark first and
          CRLF after each row
        - defuse a text cell a spreadsheet would read as a formula, and quote what holds a
          separator, a quote or a line break
        - write the operation of each invoice in a column of its own, a test one as test
        - write an amount as a number, never defused, and a missing value as an empty cell
        - write export.json from the same model, the same text every time
        - are named in a manifest with the period, the moment, the notation, the counts and every
          file as measured
        - are archived under the period, the moment and the language, with nothing a file system
          refuses
    - what an export holds of what was written off
        - as of a moment before an entry is what an export taken then held, row for row and byte for
          byte
        - holds an entry recorded ${when}: ${held ? 'yes' : 'no'}
        - writes each kind and occasion with what it names, and never who wrote it
        - names the day an entry was written on, as it was recorded, not the day its moment falls on
          now
        - holds the entries of the invoices of the months, written after the months ended too, and
          none of an invoice outside them
        - holds no entry of an invoice of the months issued after the moment
        - lists the entries by invoice, then by when each was recorded, then by id, however the
          store handed them
        - in ${locale}, with nothing written off, is a table of its header alone
        - write a reason as every text cell: a formula defused, a separator and a quote quoted
        - are counted in the manifest
- `packages/nest/tests/an-operator-exports-the-invoice-register.test.js`
    - an export as of a moment
        - is the same archive, byte for byte, asked for again after more was recorded
        - in another language writes other tables from the same export.json
        - lists the settlements recorded by then, each with the payment the gateway reported
        - holds every invoice of the months and what was written off of each, however many reads
          they take
        - is read outside the tenants' row-level policy, every read of it

<!-- END proof -->

### SC-ADM-044 — An operator lists what subscribers still owe and are still owed, across every tenant

🔵 _(Superseded on 2026-12-21 by `SC-ADM-066`.)_ 💰 The open items list every invoice that still owes
something — its gross less what is settled against it, as the subscriber's record reads it —
whichever subscriber and tenant it was for, a tenant deleted since included, the oldest due date
first, fifty to a page; a cancelled invoice and a cancellation invoice are never among them, and the
replacement is. Each names its number, its due date, how many days it is overdue in the
installation's time zone, the subscriber as the invoice names it with the way into its record, its
gross and what it still owes, how it is paid — by direct debit or card, with the last four digits,
or by transfer — and how its latest collection attempt ended. They can be narrowed to the invoices
due before today. Beside them stand the credits the operator still owes, the oldest first, each with
its subscriber as the record names it now, what it arose from, when, its amount and what is open of
it, paid out from its row with the second factor as from the record; and per currency what is owed,
of it what is overdue, and what the credits hold. What an invoice owes and what a credit holds are
read by the same rule the record reads them by, and never kept a second time beside the rows they
come from. Only the platform administrator reaches them (`SC-ADM-001`), and they read past the
tenants' row-level policy the way the administration does (`SC-SEC-022`).

_Source:_ #335 (decided 2026-10-26) · #276

### SC-ADM-066 — An operator lists what subscribers still owe and are still owed, across every tenant

🟢 💰 The open items list every invoice that still owes something —
its gross less what is settled against it and what stands written off (`SC-PRIC-125`), as the
subscriber's record reads it — whichever subscriber and tenant it was for, a tenant deleted since
included, the oldest due date first, fifty to a page; a cancelled invoice and a cancellation invoice
are never among them, and the replacement is. Each names its number, its due date, how many days it
is overdue in the installation's time zone, the subscriber as the invoice names it with the way into
its record, its gross and what it still owes, how it is paid — by direct debit or card, with the
last four digits, or by transfer — and how its latest collection attempt ended. They can be narrowed
to the invoices due before today. Beside them stand the credits the operator still owes, the oldest
first, each with its subscriber as the record names it now, what it arose from, when, its amount and
what is open of it, paid out from its row with the second factor as from the record; and per
currency what is owed, of it what is overdue, and what the credits hold. What an invoice owes and
what a credit holds are read by the same rule the record reads them by, and never kept a second time
beside the rows they come from. Only the platform administrator reaches them (`SC-ADM-001`), and
they read past the tenants' row-level policy the way the administration does (`SC-SEC-022`).

_Source:_ #335 (decided 2026-10-26) · #276 · #339 (decided 2026-12-15)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-open-invoice-is-overdue-from-the-day-after.test.js`
    - an open invoice
        - due ${dueDate} and read on ${today} is ${days} days overdue
        - a day that is no day is refused rather than counted
    - the latest attempts
        - are each invoice’s highest attempt, in whatever order the attempts come
        - are none of no attempts
- `packages/nest/tests/an-operator-reads-the-open-items.test.js`
    - the open invoices
        - are those that still owe, the oldest due date first, with what each owes and how many days
          it is overdue in the installation’s zone
        - name one issued in a test operation as one, and one issued live as live
        - say how each is paid and how its latest collection attempt ended
        - say the payment method the latest attempt charged, one that replaced the invoice’s since
          included, and before any attempt the invoice’s
        - overdue alone, are those due before today, today not among them
        - are read ${OPEN_ITEMS_PAGE_SIZE} to a page, the next one named by the last on it
    - the open credits
        - are those the operator still owes, the oldest first, each with its subscriber as the
          record names it now
    - the totals of the open items
        - add up what is owed per currency, what is overdue today apart, and what the credits hold
    - every read of the open items
        - runs outside the tenants' row-level policy, a page in a few reads
    - an open item the store lists and cannot read
        - fails the page of invoices rather than leaving the invoice off it
        - fails the page of invoices rather than show a payment method other than the one its latest
          attempt charged
        - fails the page of invoices where the payment methods are not wired, which collecting
          refuses to start without
        - fails the page of credits rather than leaving the credit off it
    - the requests as the routes take them
        - overdue alone is true or false, and a page goes on after an id of a length one can have
        - a query string’s text asks for overdue ones alone only where it says true
    - where the open items are served
        - beside the credits and the cases to reconcile, and nowhere what collections bring is not
          recorded
        - its page announced under payments.read where they are served
- `packages/nest/tests/the-record-reads-what-is-written-off.test.js`
    - what an invoice partly written off still owes
        - is read in the open items as the subscriber’s record reads it
- `packages/ui-vue/tests/component/an-operator-reads-the-open-items.test.ts`
    - the open items
        - read each list and the totals once, and say per currency what is owed, overdue and held as
          credit
        - list each open invoice with what it owes, the days it is overdue, how it is paid and its
          last collection
        - name an invoice issued in a test operation a test beside its number, and one issued live
          as before
        - lead into a subscriber’s record wherever the shell put the subscribers
        - overdue alone asks for those again, and reads neither the credits nor the totals anew
        - say so where nothing is open
        - list each open credit with its origin, and offer its payout only where the platform takes
          one
    - the open items’ days
        - are the days of ${timeZone ?? 'UTC, where the manifest names no zone'}: ${day}
    - a credit paid out from the open items
        - is recorded for its subscriber behind the second factor, and the credits and totals are
          read again
- `packages/ui-vue/tests/open-items-resource.test.js`
    - the open items’ requests
        - every operation the descriptor declares is pinned here
        - a page of open invoices for ${JSON.stringify(request)} asks ${url}
        - a page of open credits for ${JSON.stringify(request)} asks ${url}
        - the totals ask /open-item-totals
- `packages/ui-vue/tests/use-open-items.test.js`
    - useOpenItems
        - reads the first page of open invoices and credits and the totals at once
        - overdue alone reads the invoices anew from their first page, and leaves the credits as
          they are
        - the next page of each list is added after the last row read
        - a page of invoices for a filter left while it was on its way is dropped
        - a page asked for twice before the first answer is added once
        - a page that fails is the list’s failure, for the list on screen
        - a credit is paid out for its subscriber behind the second factor, and the credits and
          totals read again
        - a payout the second factor was not given for records nothing and reads nothing again
        - offers a payout only where the platform takes one

<!-- END proof -->

### SC-ADM-045 — An operator lists every contract, a former subscriber's included

🟢 💰 The contract register lists every contract of the installation,
a former subscriber's and a deleted tenant's included: a register that forgets a subscriber once its
tenant is gone answers the one question it exists for wrongly. The open items (`SC-ADM-066`) are a
list of their own.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md` · #335

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-reads-the-contract-register.test.js`
    - the contract register
        - is the contracts in force today in the installation’s zone, the latest start first, each
          with its subscriber as the record names it now and its tenant
        - narrowed to one standing on a day asked for, reads every standing on that day
        - is read ${CONTRACT_REGISTER_PAGE_SIZE} to a page, the next one named by the last on it
        - runs outside the tenants' row-level policy, a page in three reads
        - is read on the last day a day has a day after, and on the first of the year 1000
        - fails a page with a contract whose subscriber the store cannot read, rather than leave it
          off
        - is not read without the installation’s time zone, which invoicing requires
    - the register as the route takes it
        - a standing it knows, a day the calendar has from the year 1000 to the day before the last,
          and an id of a length one can have
    - where the contract register is served
        - beside a subscriber’s contracts, and nowhere they are not
        - its page announced under contracts.read where it is served

<!-- END proof -->

### SC-ADM-046 — The contract register reads where each contract stands on a day of the installation

🟢 💰 The contract register (`SC-ADM-045`) lists the contracts the latest start first, fifty to a
page, narrowed to where they stand on a day — today in the installation's time zone unless the
operator picks another: in force on it, ended before it, starting after it, never in force, or all.
A contract is in force on a day the way the subscriber's record marks it (`SC-ADM-041`), so one that
ends during a day and its successor that begins then are both in force on that day. Each names its
subscriber as the record names it now, its tenant or that the application no longer has it or
deleted it, the plan and the add-ons it was concluded on, its first and last day, its standing on
that day and its price per period, and leads into the subscriber's record with that contract open.
The subscriptions page says that it shows the current state per tenant and, where the register is
offered, points to it. The register is offered where a subscriber's contracts are (`SC-AUD-016`),
only the platform administrator reaches it (`SC-ADM-001`), and it reads past the tenants' row-level
policy the way the administration does (`SC-SEC-022`).

_Source:_ #335 (decided 2026-10-26) · #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-contract-stands-where-its-days-put-it.test.js`
    - the first moment of a day
        - of ${day} in ${zone} is ${first}
        - of ${day} is refused as no day
        - after the last day a day names is refused, and is no day that sorts before it
        - a year below 1000 is written with four digits, so it sorts before the year 1000
        - in a zone the runtime does not know is refused
    - where a contract stands on a day
        - from ${from} until ${until ?? 'open-ended'}: ${expected}
        - is read on the installation’s day, not the UTC one
    - the moments the register asks a store for
        - for ${state} on 2026-02-17 in Berlin are ${window.kind}
    - a window of the register
        - holds a contract on ${day} exactly where its days give it the window's standing
    - a contract as the register lists it
        - names its subscriber, its tenant, what it was concluded on, its days and where it stands
          today
        - says so where the application no longer has the tenant, and where it soft-deleted it
- `packages/nest/tests/an-operator-reads-the-contract-register.test.js`
    - the contract register
        - is the contracts in force today in the installation’s zone, the latest start first, each
          with its subscriber as the record names it now and its tenant
        - narrowed to one standing on a day asked for, reads every standing on that day
        - is read ${CONTRACT_REGISTER_PAGE_SIZE} to a page, the next one named by the last on it
        - runs outside the tenants' row-level policy, a page in three reads
        - is read on the last day a day has a day after, and on the first of the year 1000
        - fails a page with a contract whose subscriber the store cannot read, rather than leave it
          off
        - is not read without the installation’s time zone, which invoicing requires
    - the register as the route takes it
        - a standing it knows, a day the calendar has from the year 1000 to the day before the last,
          and an id of a length one can have
    - where the contract register is served
        - beside a subscriber’s contracts, and nowhere they are not
        - its page announced under contracts.read where it is served
- `packages/ui-vue/tests/component/an-operator-reads-the-contract-register.test.ts`
    - the contract register
        - reads the contracts in force today once, and says the day it read them on
        - lists each contract with its subscriber, its tenant, what it was concluded on, its term,
          its standing and its price
        - writes its days in German as German does
        - leads into the subscriber’s record with the contract open, wherever the shell put the
          subscribers
        - a standing or a day picked asks for those, from the first page
        - loads the next page after the last row read
        - says so where no contract stands so
- `packages/ui-vue/tests/component/subscriber-record-shows-the-contracts.test.ts`
    - the subscriber's record shows its contracts
        - opens the contract its address names, and brings it into view
        - brings the contract its address names into view when the record answers after the
          contracts
        - brings the contract its address names into view once, however often the record and its
          contracts are read again
        - brings the contract into view where it shows only on a later read
- `packages/ui-vue/tests/component/the-subscriptions-page-says-what-it-shows.test.ts`
    - the subscriptions page
        - points to the contract register where that is served
        - says only what it shows where the register is not served
        - shows an application’s own subtitle instead
- `packages/ui-vue/tests/contract-register-resource.test.js`
    - the contract register’s requests
        - every operation the descriptor declares is pinned here
        - a page for ${JSON.stringify(request)} asks ${url}
- `packages/ui-vue/tests/use-contract-register.test.js`
    - useContractRegister
        - reads the contracts in force today at once, and says the day the platform read them on
        - a standing or a day picked reads the register anew from its first page, and a cleared day
          asks for today
        - a day still being typed is not asked for, and the last whole day stays
        - a later page is read on the day the first one was, across midnight too
        - a page for a standing left while it was on its way is dropped

<!-- END proof -->

### SC-ADM-072 — The operator is shown which paid subscriptions run without a contract

🔵 _(Superseded on 2026-12-23 by `SC-ADM-073`.)_ 💰 What a subscription costs stands in its contract,
so one without is charged nothing while the tenant uses its package. The tenant list and the
subscriptions page mark a tenant whose subscription runs and is paid for and that has neither a
contract in force nor one that begins later. Both are judged at the moment of the question: a
contract that ends today counts until it ends. A pilot, a trial, a subscription that waits for the
sales team and one that ended are not marked. The subscriptions page lists each subscription of the
installation, says how many run without a contract and can show just those; with none it says
nothing, and where the answer cannot be read, both pages say so. It is offered where the platform
writes the contracts, only to the platform administrator (`SC-ADM-001`), and reads past the tenants'
row-level policy the way the administration does (`SC-SEC-022`).

_Source:_ #339

### SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract

🟢 💰 What a subscription costs stands in its contract, so one without is charged nothing while the
tenant uses its package. The tenant list and the subscriptions page mark a tenant whose subscription
runs and is to be paid for and that has neither a contract in force nor one that begins later. Both
are judged at the moment of the question: a contract that ends today counts until it ends. A pilot,
a trial that still runs, a subscription that waits for the sales team and one that ended are not
marked.

A trial that ran out grants what it did until the application converts or ends it (`SC-SUB-056`,
`SC-CANC-027`). One that ran out two days ago or longer is marked: its run did not come, or the
conversion was refused. In the two days before, the application may still be about to decide.

The subscriptions page lists each subscription of the installation, says how many run without a
contract and can show just those; with none it says nothing, and where the answer cannot be read,
both pages say so. It is offered where the platform writes the contracts, only to the platform
administrator (`SC-ADM-001`), and reads past the tenants' row-level policy the way the
administration does (`SC-SEC-022`).

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/prisma-admin-resources.test.js`
    - every subscription is listed, whatever bounds the other lists
- `packages/nest/tests/a-subscription-without-a-contract-is-shown.test.js`
    - without a contract, the operator is shown
        - ${what}: ${shown ? 'yes' : 'no'}
        - nobody who has no subscription
    - an active subscription is under a contract
        - ${what}: ${under ? 'yes' : 'no'}
        - not under another tenant's
    - the question of a list
        - about nobody asks no store
        - about two tenants names the one without a contract, and reads only its subscription
        - about a tenant named twice names it once
        - reads no subscription where everybody has a contract
        - takes one read of each store, however many tenants it names
        - answers for nobody it was not asked about, whatever a store returns
        - over a port that cannot read several tenants at once says what is missing
    - the route of the question
        - on ${on.name} with ${pipe} answers the platform's administrator
        - refuses ${who}, and reads nothing
        - takes a page of tenants and refuses one more, and an empty id
    - the question is offered
        - where
- `packages/ui-vue/tests/component/lists-mark-an-uncharged-subscription.test.ts`
    - marks the tenant nobody charges, and asks once for the page
    - where the platform writes no contracts it asks nothing and marks nobody
    - says that the answer could not be read, and marks the tenant once it can
    - the notice of the subscription list
        - is not there where every subscription has its contract
        - for %j says "%s"
        - for %j says it in German: "%s"
        - its switch shows only those, and all again
        - says that the subscriptions could not be read rather than showing none
- `packages/ui-vue/tests/tenant-subscriber-resource.test.js`
    - tenantsResource.withoutContract
        - names each tenant once, and answers those nobody charges
        - no tenants, no request
        - an answer with no body is an error, not a list where everybody is charged
        - one part that fails fails the whole, so no list seems complete that is not
    - a list of many tenants
        - is asked in parts a proxy lets through, and answered whole: ${question}
        - is asked one part after the other: ${question}
- `packages/ui-vue/tests/use-subscriptions-without-contract.test.js`
    - useSubscriptionsWithoutContract
        - asks once for the tenants shown, and says of each whether nobody charges it
        - with ${label}, nothing is asked and nobody is marked
        - an empty list asks nothing
        - a read that fails leaves an error and nobody marked, and asked again it answers
- `examples/notesapp/tests/integration/the-operator-sees-a-subscription-without-a-contract.integration.test.mjs`
    - the operator of the notes app sees who nobody charges, on PostgreSQL
        - the manifest announces it, and the operator is shown the one without a contract
        - a tenant is refused, for its own subscription too
        - once the application writes the contract, it is charged and shown no longer

<!-- END proof -->

### SC-ADM-076 — The operator is shown a change of plan that is due and was not made

🔵 _(Superseded on 2026-12-28 by `SC-ADM-078`.)_ 💰 While a scheduled change of plan is due and not
made, the account charges nothing from its date on (`SC-PRIC-155`), and while the move of a
retirement is, it does not charge the plan (`SC-PRIC-062`). The tenant's page in the administration
says so above everything else: which of the two was not made and since what day, what that means for
what is charged, and why, with what the operator can do. A refusal is told in the words of the
refusal (`SC-LANG-005`), and no code is shown. One for an add-on that does not fit the new plan
names that add-on, and one for the party to the contract says what is missing there.

Whether it is due is judged at the moment of the question, by the rule the run decides by. A change
that was made, settled by a cancellation or taken back is not shown. The reasons are those recorded
since it was due, the newest first. A failed attempt on record is shown at once. Without one, the
page waits two days, because the run may still be to come, and then says that no attempt is on
record; where the application lets nothing make scheduled changes, it says that, and, while a
contract is in force, that the previous plan is still being charged, unless the plan waits for the
move of a retirement as well.

A tenant that never had a contract was never charged, and where the platform writes the contracts, a
scheduled change writes its first one. An application may leave that change lying until the tenant
concludes a contract, and the deletion does not wait for it either (`SC-PRIV-033`). So where a run
makes such changes and no attempt is on record, the page shows nothing of it. A failed attempt is
shown, with the word that nothing was ever charged instead of that charging stopped.

Where it stops: a reason is recorded once until the server restarts (`SC-CHG-037`), so where two
reasons alternate the newest one shown need not be the last, and the page cannot tell whether the
run still comes. Where the subscription ended before the move of a retirement was made, the page
says that it will not be made and that the plan stays uncharged from its date to the end
(`SC-CHG-042`), and says nothing where nothing stays uncharged; where a change of plan made first
took the subscription off the retired version, the move is not shown any more, though that time
stays uncharged. Where the installation hands over no way to read its audit log, the page says that
it cannot read it, and that the reason is there if an attempt failed; of a tenant that never had a
contract it then shows no scheduled change, even where an attempt failed. Where the platform writes
no contracts, a change writes none either and there is no reason to leave one lying, so the change
of every tenant is shown. The tenant is not told.

It is offered only to the platform administrator (`SC-ADM-001`), and reads past the tenants'
row-level policy the way the administration does (`SC-SEC-022`).

_Source:_ #339

### SC-ADM-078 — The operator is shown a change of plan that is due and was not made

🟢 💰 While a scheduled change of plan or the move of a retirement is due and not made, the account
charges nothing from its date on, the add-ons included (`SC-PRIC-155`, `SC-PRIC-154`). The tenant's
page in the administration says so above everything else: which of the two was not made and since
what day, what that means for what is charged, and why, with what the operator can do. A refusal is
told in the words of the refusal (`SC-LANG-005`), and no code is shown. One for an add-on that does
not fit the new plan names that add-on, and one for the party to the contract says what is missing
there.

Whether it is due is judged at the moment of the question, by the rule the run decides by. A change
that was made, settled by a cancellation or taken back is not shown. The reasons are those recorded
since it was due, the newest first. A failed attempt on record is shown at once. Without one, the
page waits two days, because the run may still be to come, and then says that no attempt is on
record; where the application lets nothing make scheduled changes, it says that, and, while a
contract is in force, that the previous plan is still being charged, unless the plan waits for the
move of a retirement as well. A move that waits for a change due before it (`SC-CHG-052`) is not
shown beside that change unless an attempt at the move failed: it is the change that is missing.

A tenant that never had a contract was never charged, and where the platform writes the contracts, a
scheduled change writes its first one. An application may leave that change lying until the tenant
concludes a contract, and the deletion does not wait for it either (`SC-PRIV-035`). So where a run
makes such changes and no attempt is on record, the page shows nothing of it. A failed attempt is
shown, with the word that nothing was ever charged instead of that charging stopped.

Where it stops: a reason is recorded once until the server restarts (`SC-CHG-037`), so where two
reasons alternate the newest one shown need not be the last, and the page cannot tell whether the
run still comes. Where the subscription was ended at once before the move of a retirement was made,
no contract is left to succeed, and the move is not shown any more; nor is it where a change of plan
made first took the subscription off the retired version. Its time from the date is charged as
`SC-PRIC-156` says. Where the installation hands over no way to read its audit log, the page says
that it cannot read it, and that the reason is there if an attempt failed; of a tenant that never
had a contract it then shows no scheduled change, even where an attempt failed. Where the platform
writes no contracts, a change writes none either and there is no reason to leave one lying, so the
change of every tenant is shown. The tenant is not told.

It is offered only to the platform administrator (`SC-ADM-001`), and reads past the tenants'
row-level policy the way the administration does (`SC-SEC-022`).

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-change-not-made-is-shown.test.js`
    - a scheduled change that is due and not made
        - is shown with the reason the run recorded, as the contract refused it
        - is not shown once it was made, though its entry stays in the log
        - without an attempt on record, due for ${what}: ${expected.length ? 'shown' : 'left to the
          run'}
        - ${what}: ${expected?.length ? 'shown' : 'not shown'}
        - of a tenant without a subscription: nothing
    - which entries of the audit log are the reason
        - ${what} ${counts ? 'counts' : 'does not count'}
        - the application’s query names ${what}: that is the reason, though the entry names another
          change
        - the log is asked for that tenant, that action and since that day alone
        - a port of the application’s own that answers for another tenant as well tells nothing of
          that one
        - several: each once, the newest first, a refusal by its code
        - refused for one add-on after the other: each of them, a second time not again
        - a contract refused with ${code}: what is wrong with the party, as a move says it, without
          its values
        - a reason this version does not know is a failure, and the error an entry holds is in no
          answer
        - a contract refused without a code is told as refused, without one
        - the installation hands over no way to read its log, ${what}
    - what the runs write is what the page reads
        - a contract refused: with its code and the values it named
        - refused for one add-on and, once that is put right, for the next: both are recorded, each
          once
        - the application’s query ${what}: the page says that it disagrees
        - a move whose tenant has no subscriber: by the retirement it belongs to
    - what a scheduled change not made means for what is charged
        - ${what}: ${expected}
        - nothing makes scheduled changes here: said after two days, and never from the log
        - the account says the same: from that day on nothing is charged, the add-on included
    - a scheduled change nobody tried, by the contracts of its tenant
        - ${what}, and ${state}: ${expected ? expected[0] : 'not shown'}
        - a move due beside it is shown as ever, though the tenant never had a contract
        - ${what}, its contracts are read ${expected.length ? 'once' : 'not at all'}
    - the move of a retirement that is due and not made
        - is shown with its reason, and says that nothing is charged
        - the account says the same: from its day on neither the plan nor the add-on is charged
        - is not shown where ${what}
        - is shown beside the change that waits for it, each with its own reason
        - told for a day after that of a scheduled change › it waits for the change: the change
          alone is shown, and nothing is charged from its day
        - told for a day after that of a scheduled change › without any attempt on record, the
          change is the one no run came for
        - told for a day after that of a scheduled change › an attempt at the move that failed is
          shown beside it
        - told for a day after that of a scheduled change › where nothing makes the change, the move
          waits for nothing and is shown
        - told for a day after that of a scheduled change › nor on the day of the change itself
        - an application without notices has no move to show, and its changes are shown
        - ${what}: ${expected.length ? expected[0] : 'not shown'}
    - whether the subscription has ended is said with the change
        - ${what}: ${subscriptionEnded}, for a scheduled change and a move alike
    - a move and a scheduled change that are both due
        - ${what}: both are shown, the move first
        - where nothing makes scheduled changes: ${what}
- `packages/nest/tests/an-operator-reads-which-changes-were-not-made.test.js`
    - who reads which changes of a tenant’s plan were not made
        - ${on.name}: the operator, with the reason and without the error the log holds
        - ${on.name}: ${who} is refused before anything is read
        - each tenant is told of its own change and its own reason
        - a tenant with nothing due answers an empty list, whatever another one has
        - a tenant the application does not have is not found, and no subscription is read
    - how it is read
        - the tenant, its subscription and the log past the row-level policy of the tenants
        - while the installation is locked for maintenance it answers
    - where it is announced
        - with the tenants and their billing, beside the route
        - without ${without}, there is neither the announcement nor the route
        - an application that hands over no way to read its log starts, and leaves the change to the
          run first
        - where the platform ${contracts}, a change nobody tried of a tenant that never had one is
          ${told}
        - an application that lets nothing make scheduled changes is told so, not that no attempt is
          on record
- `packages/ui-vue/tests/a-change-not-made-is-worded.test.js`
    - every answer has its sentence
        - ${language}: ${kind}, ${charging}: a title with its day and nothing left unsaid
        - ${language}: ${reason} is told in words
    - a change that waits for the move to a new version says which of the two comes first
    - a change of the plan that waits for an add-on says so, whichever change it is
    - a contract that was refused
        - ${code}: names what it was refused for, and what still helps from the date on
        - two add-ons refused for the same are two reasons, and what helps is said once
        - a refusal of the catalogue beside one of the application: each has its own way out
        - an entry that does not name the add-on is told in the refusal’s own words
        - any other refusal is told in its own words, and sends nobody to the catalogue or the
          tenant
        - a move whose new version takes no bookings: the tenant can choose again while it runs, and
          the data or a deletion is left once it ended
        - two refusals that read the same are one line, with the newest day
        - ${what}: says where the reason stands, and shows no code
    - nothing is said twice, and nothing that is not known
        - without a contract, the sentence of the list says it, and the reason is not repeated
        - without a contract, a log the page cannot read is still pointed at: it may hold why the
          run wrote none
        - a log the page cannot read is not said to hold a reason: no run may have tried
        - a move that failed after the subscription ended names its reason and is charged once made:
          a run still makes it
        - a tenant never charged is not told that charging stopped, nor what is outstanding
        - ${reasons.map(({ reason }) =&gt; reason).join(', ')}: ${tries ? 'the next run tries again'
          : 'no run is promised'}
        - a reason nobody recorded has no day
    - useChangesNotMade, on the tenant’s page
        - where the manifest announces it, the changes are read for the tenant
        - with ${label}, nothing is asked and nothing is shown
        - an answer for the tenant left behind never shows under the next one
        - a tenant the server does not know shows nothing, and no error
        - ${why} is an error
- `packages/ui-vue/tests/component/tenant-detail-shows-a-change-not-made.test.ts`
    - the tenant detail shows a change of plan that was not made
        - first on the page, with its day in the installation’s zone, what is charged and why
        - several reasons are a list, the newest first; one is none
        - what helps stands once, after two add-ons refused for the same
        - a move and a change are two notices, in the order they came
        - where nothing is due there is no notice, and no place kept for one
        - where the platform does not serve it, nothing is asked and nothing shown
        - a read that fails says so beside the page, and asks again on retry
        - the next tenant under the same page shows its own, not the one before
- `packages/ui-vue/tests/tenant-subscriber-resource.test.js`
    - tenantsResource.changesNotMade
        - asks which changes of the tenant's plan were not made, with its slug escaped
        - an unknown tenant is refused with its code, not answered as one with nothing due
        - an answer with no body is an error
- `examples/notesapp/tests/integration/a-deletion-waits-for-a-plan-change-that-is-due.integration.test.mjs`
    - a tenant of the notes app whose plan change waits is due for deletion, on PostgreSQL
        - the operator is shown that change with the reason the contract was refused for
        - once the add-on has a price, the month is charged and the next run deletes it

<!-- END proof -->

### SC-ADM-047 — The invoice register's export is one archive whose bytes repeat

🔵 _(Superseded on 2026-12-22 by `SC-ADM-068`.)_ 💰 The export (`SC-ADM-043`) covers the months the
register reads (`SC-ADM-042`), at most twelve, as of a moment on the installation's clock: five
minutes before it is asked for unless the operator names an earlier one. A later one is refused with
a sentence naming the latest it may be, because a store stamps what it records when the writing
begins, and what was still being written would otherwise join an export already handed over. It
holds the invoices issued by then, a cancellation invoice in the month of its date; the settlements
recorded against them by then, after the months ended too; a cancellation where recorded by then;
and a document's checksum where archived by then, and otherwise none. It is one ZIP: a table of the
invoices, one of their lines and one of the settlements — in German with semicolons and decimal
commas or in English with commas and points, a byte order mark first and CRLF after each row, a text
cell a spreadsheet would read as a formula defused —, `export.json` with the same rows following a
schema `@saasicat/spec` publishes, and last a manifest naming the months, the moment, the time zone,
the language and the size and SHA-256 of each file before it. The files are stored uncompressed,
each dated the moment the export is as of, so the same months as of the same moment in the same
language are the same bytes, and two hand-overs are compared by the archive's SHA-256, which the
audit log records with who took it, when, the months and the moment. It is taken from the invoices
page or with `<app> invoices export`, which writes into the directory named or the current one and
refuses to write over a file of the same name. It is a read, so it asks for no second factor, only
the platform administrator reaches it (`SC-ADM-001`), and it reads past the tenants' row-level
policy the way the administration does (`SC-SEC-022`).

_Source:_ #335 (decided 2026-10-27) · #276

### SC-ADM-068 — The invoice register's export is one archive whose bytes repeat

🟢 💰 The export (`SC-ADM-043`) covers the months the register reads (`SC-ADM-042`), at most twelve,
as of a moment on the installation's clock: five minutes before it is asked for unless the operator
names an earlier one. A later one is refused with a sentence naming the latest it may be, because a
store stamps what it records when the writing begins, and what was still being written would
otherwise join an export already handed over. It holds the invoices issued by then, a cancellation
invoice in the month of its date; the settlements recorded against them by then, after the months
ended too; what was written off of them and taken back (`SC-PRIC-125`), each entry recorded by then,
after the months ended too, but not who wrote it; a cancellation where recorded by then; and a
document's checksum where archived by then, and otherwise none. It is one ZIP: a table of the
invoices, one of their lines, one of the settlements and one of what was written off and taken back
— in German with semicolons and decimal commas or in English with commas and points, a byte order
mark first and CRLF after each row, a text cell a spreadsheet would read as a formula defused —,
`export.json` with the same rows following a schema `@saasicat/spec` publishes, and last a manifest
naming the months, the moment, the time zone, the language and the size and SHA-256 of each file
before it. The files are stored uncompressed, each dated the moment the export is as of, so the same
months as of the same moment in the same language are the same bytes, and two hand-overs are
compared by the archive's SHA-256, which the audit log records with who took it, when, the months
and the moment. It is taken from the invoices page or with `<app> invoices export`, which writes
into the directory named or the current one and refuses to write over a file of the same name. It is
a read, so it asks for no second factor, only the platform administrator reaches it (`SC-ADM-001`),
and it reads past the tenants' row-level policy the way the administration does (`SC-SEC-022`).

_Source:_ #335 (decided 2026-10-27) · #339 (decided 2026-12-15) · #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/invoice-export-cli-flow.test.js`
    - an export the command writes
        - is the archive the export hands, under its name in --out, asking for no second factor or
          confirmation
        - passes the months, the moment and the language on as typed, and nothing where none is
          given
        - is written into the current directory where no --out is given
        - is recorded in the audit log under the operator, with the months, the moment and its
          SHA-256
    - an export the command refuses
        - where the audit log cannot record it, taking back the file it wrote
        - for ${why}, with exit code 1, before it asks who acts
        - as the route does, with the export’s code and exit code 1, writing nothing
        - over a file of its name, with exit code 6, leaving the file as it was and recording
          nothing
    - the command
        - prints where it wrote the archive, what it holds and its SHA-256
        - prints the same as JSON with -o json
- `packages/core/tests/an-export-is-what-was-recorded-by-its-moment.test.js`
    - the moment an export is as of
        - is five minutes before the request where none is asked for, to the whole second
        - is the one asked for on a clock of the installation’s zone, up to that latest moment
        - is refused a second after that latest moment, naming both
        - that is no day and time is refused rather than guessed
        - ${asked} in Berlin, where the clock goes back or forward that night, is ${first}
        - five minutes back in the hour the clock shows twice is the first time it showed it, so the
          manifest’s moment asked again is the same
        - that a clock shows twice is the first of the two, and one it skips the moment it jumps to
        - ${text} is ${is ? '' : 'not '}a day and a time
    - the schema an export is published under
        - names the tax treatments, settlement kinds and languages core writes, no more
        - names the operations an installation issues its invoices in, no more
        - names the kinds and occasions of the entries core writes, no more, and never who wrote one
        - names the format version core writes, in the export and in its manifest
        - takes a day and a month in the shapes core reads them
    - the files an export is written to
        - are the four tables and export.json, in that order
        - in ${locale}: separated by ${delimiter}, amounts as ${amount}, a byte order mark first and
          CRLF after each row
        - defuse a text cell a spreadsheet would read as a formula, and quote what holds a
          separator, a quote or a line break
        - write the operation of each invoice in a column of its own, a test one as test
        - write an amount as a number, never defused, and a missing value as an empty cell
        - write export.json from the same model, the same text every time
        - are named in a manifest with the period, the moment, the notation, the counts and every
          file as measured
        - are archived under the period, the moment and the language, with nothing a file system
          refuses
    - what an export holds of what was written off
        - as of a moment before an entry is what an export taken then held, row for row and byte for
          byte
        - holds an entry recorded ${when}: ${held ? 'yes' : 'no'}
        - writes each kind and occasion with what it names, and never who wrote it
        - names the day an entry was written on, as it was recorded, not the day its moment falls on
          now
        - holds the entries of the invoices of the months, written after the months ended too, and
          none of an invoice outside them
        - holds no entry of an invoice of the months issued after the moment
        - lists the entries by invoice, then by when each was recorded, then by id, however the
          store handed them
        - in ${locale}, with nothing written off, is a table of its header alone
        - write a reason as every text cell: a formula defused, a separator and a quote quoted
        - are counted in the manifest
- `packages/nest/tests/an-operator-exports-the-invoice-register.test.js`
    - the archive an export is handed over as
        - holds the four tables, export.json and the manifest last, each stored and named with its
          size and SHA-256
        - is written as the schema @saasicat/spec publishes it says, export.json and manifest.json
          alike
        - dates every file the moment it is as of, as a clock in the installation’s zone shows it,
          in two-second steps
        - dates it 1 January 1980, the earliest a ZIP names, as of a moment before then
        - is downloaded as a ZIP under the months, the moment and the language
    - an export as of a moment
        - is the same archive, byte for byte, asked for again after more was recorded
        - in another language writes other tables from the same export.json
        - lists the settlements recorded by then, each with the payment the gateway reported
        - holds every invoice of the months and what was written off of each, however many reads
          they take
        - is read outside the tenants' row-level policy, every read of it
    - what an export holds of what was written off
        - holds each entry recorded by the moment, by its invoice and when it was recorded, and
          never who wrote it
        - is the same archive, byte for byte, asked for as of a moment before an entry recorded
          since
        - holds an entry recorded ${when} five minutes before the request, where no moment is asked
          for: ${held ? 'yes' : 'no'}
    - the audit log
        - that cannot record the export refuses it, and nothing is handed over
        - records who took which archive: the months, the moment, the language, what it holds and
          its SHA-256
    - the exports refused
        - ${why}, with its code, nothing read and nothing recorded
        - as of a moment too late, naming the latest one it may be as of
    - what the export takes
        - two months, a moment and a language, and nothing else
        - a moment without its seconds
        - refuses ${why}
    - the manifest names what the export writes to the audit log
- `packages/ui-vue/tests/component/an-operator-reads-the-invoice-register.test.ts`
    - the invoices exported for a tax advisor
        - downloads the months the register shows, as of five minutes ago in the screen’s language
        - as of the moment and in the language picked, and starts again from five minutes ago when
          opened again
        - refused, says why in the dialog, which stays open, and saves nothing
        - is not offered for months the register cannot read
- `packages/ui-vue/tests/invoice-register-resource.test.js`
    - the export’s request
        - of ${JSON.stringify(query)} asks ${url} for its bytes, never after an invoice
- `packages/ui-vue/tests/use-invoice-export.test.js`
    - what an export starts from
        - is five minutes ago, in the screen’s language
        - on a screen in ${screen} writes the tables in ${locale}
    - the moment an export may be asked as of
        - ${JSON.stringify(asOf)} is ${valid ? '' : 'not '}one
    - an export downloaded
        - asks for the register’s months as of the moment, in the language picked, and saves what
          came
        - asks for no month and no moment where the inputs are empty
        - that is refused throws the refusal and saves nothing

<!-- END proof -->

### SC-ADM-048 — Every day the administration shows is a day of the installation

🟢 💰 Every moment the administration shows as a day is the day it falls on in the installation's time
zone, which `config/saas.yaml` names and the administration reads from its manifest: an attempt sent
at 00:30 on 2 November in Berlin is on 2 November for an operator in Berlin and one in New York
alike, beside the days overdue the platform counts in that zone. A moment something ends at — a
period, a trial, a minimum term — is shown as the last day it still covers there, as a contract's
last day is (`SC-ADM-046`). A day somebody picked in a date field and stored as that day's UTC
midnight — a version's validity by the platform, a pilot's end by the application's pilot routes —
is shown as that day in every zone, and today in a form is the installation's today. Where the file
names no zone, the days are UTC days. A moment shown with its time of day is the reader's, with the
zone named; and a promo code's days are read in the zone the application names for them
(`SC-PROMO-031`), which may be another.

_Source:_ #335 (decided 2026-10-27 and 2026-10-28) · #470

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - what is read of a deletion the operator began
        - held past its day: the same routes, which say since when and on which day it was found
          held
- `packages/nest/tests/an-operator-reconciles-what-matched-nothing.test.js`
    - the cases to reconcile
        - a case closed already is named by the day it was closed on in the installation’s zone
- `packages/nest/tests/the-manifest-names-the-installations-zone.test.js`
    - names the zone config/saas.yaml names, as the schema takes it
    - names none where the file names none, and the schema takes no empty one
- `packages/ui-vue/tests/a-moment-shown-as-a-day-is-the-installations-day.test.js`
    - no source of the package turns a moment into a day without saying which day
    - and finds each spelling it refuses
- `packages/ui-vue/tests/admin-error.test.js`
    - a refusal that names a day
        - writes the day the platform named as the interface writes days
        - and only the values it names as days
        - and leaves a refusal that names none as it came
- `packages/ui-vue/tests/component/a-picked-day-is-that-day-in-every-zone.test.ts`
    - a pilot’s end, read west of Greenwich
        - is the day picked in the pilots list
        - extended, is the day picked, as ${locale} writes it, and sent as it was picked
        - is the day the edit dialog opens on
    - a plan version’s days, counted east of Greenwich
        - a successor starts the day after its predecessor at the earliest
        - the predecessor ends the day before, also when the clocks go back between
- `packages/ui-vue/tests/component/a-promotion-shows-its-days-as-the-reader-writes-them.test.ts`
    - the days of a promotion
        - are written as ${locale} writes them, in its row and on its bar
        - stay the days a date field reads, once the row is open
        - order the list by day, not by how a day is written
    - a promotion whose stored value is damaged
        - says so in ${locale} and offers no field that would save a part of a value
        - gets a value of its type by choosing the type again
        - shows why another change to it was refused
- `packages/ui-vue/tests/component/an-operator-reads-the-open-items.test.ts`
    - the open items’ days
        - are the days of ${timeZone ?? 'UTC, where the manifest names no zone'}: ${day}
- `packages/ui-vue/tests/component/an-operator-retires-a-version-in-the-cockpit.test.ts`
    - retiring a version in the plan cockpit
        - says it was announced on the installation’s day
- `packages/ui-vue/tests/component/roster-primitives.test.ts`
    - AdminErrorBanner is bound unconditionally and decides for itself
        - a refusal’s day is written as the interface writes days, not as the server sent it
- `packages/ui-vue/tests/component/subscriber-record-shows-the-contracts.test.ts`
    - the subscriber's record shows its contracts
        - says when a contract was concluded and until when its minimum term runs as the
          installation’s days
- `packages/ui-vue/tests/component/tenant-detail-shows-why-a-tenant-is-held-back.test.ts`
    - the days on a tenant’s page
        - are written as ${locale} writes them, in ${timeZone}
        - are a dash where there is none
- `packages/ui-vue/tests/component/the-price-page-says-how-recent-it-is.test.ts`
    - the day of the latest entry on the price page
        - reads as ${locale} writes it, whichever entry comes first
    - what the price page says it shows
        - is named in words of %s
        - is in the currency the installation names, its prices too
        - is in euros where the page is mounted without a manifest
- `packages/ui-vue/tests/installation-day.test.js`
    - the installation’s zone
        - is the one the manifest names, and UTC where it names none
    - the day a moment falls on
        - ${iso} in ${zone} is ${day}
    - the last day an end covers
        - at ${iso} in ${zone} is ${day}
    - a day somebody picked
        - is the day it was stored as, in every zone, the last moment of it too
    - today
        - is the installation’s, which is ahead of UTC east of Greenwich
    - a day as the reader writes it
        - is the calendar day it names, and a dash where there is none
    - the days a page asks for
        - are read in the zone the shell’s manifest names
        - are UTC days without a manifest, and a dash for a value not there

<!-- END proof -->

### SC-ADM-049 — A join is shown before it is made, and held to what was shown

🟢 🔒 The operator joins in the record of the subscriber with the live tenant, choosing the earlier
one among the subscribers whose every link is closed, by customer number, legal name or VAT number —
or with `<app> subscribers join --from <customer number> --into <customer number> --reason …`,
which shows the same and writes only with `--apply`. Before anything is written both are shown side
by side, with their tenants, how many rows of each kind move, the address, invoice email and
business status the earlier record takes from the subscriber joined, the legal identity corrected as
the same entity, how the check of the VAT number is decided and that the earlier payment method goes
out of use; a join that names the preview it was shown is refused with
`SUBSCRIBER_JOIN_PREVIEW_CHANGED`, and the preview as it now stands, where anything of it changed.
The address replaces the earlier one as a whole where the subscriber joined has one; its invoice
email, business status and tax identifiers each replace or correct only where it has a value, so an
empty one does not erase a known one. The country and the business status move as one recorded
change of the tax origin with the join's reason (`SC-PRIC-043`), and the check of the VAT number
that counted for the subscriber joined counts for the number taken over. A join is refused, each
with its code, without a reason, where another legal entity is declared, into itself, for a
subscriber joined already, from one without a live tenant and into one that still has one — an open
link whose tenant the application no longer has included. The record of the subscriber joined stays
findable under its number, names the subscriber everything went to, when, by whom and why, and takes
no correction; the earlier record names every subscriber joined into it.

_Source:_ #335 (decided 2026-10-25 and 2026-10-28) · #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/subscriber-join-cli-flow.test.js`
    - the preview is the command, and the join the second one
        - without --apply it previews the two so numbered, and asks for neither factor nor
          confirmation
        - with --apply it asks for the second factor and the confirmation, joins as the operator and
          records it
        - says where the subscriber joined brings no payment method that none is in use afterwards
- `packages/core/tests/a-join-decides-what-the-earlier-record-takes.test.js`
    - the address the earlier record takes
        - replaces it as a whole where the subscriber joined has one, a line it lacks included
        - is kept where the subscriber joined has none
    - a detail of the subscriber joined
        - ${field}: replaces the earlier one where it has a value
        - ${field}: keeps the earlier one where it has none
        - ${field}: changes nothing where both are the same
        - ${field}: is corrected as the same entity where it differs, kept where it has none
        - the legal name is corrected where it differs: it is always given
    - the check of the VAT number after a join
        - is the one of the subscriber joined where the number moves with it
        - is none where the number changes and no check comes with it
        - is the later one where the number stays
    - the payment methods of the earlier subscriber
        - go out of use, all ${inUse} of them in use
    - a join is refused, the first that holds in this order
        - label
        - none where the two can be joined, and a preview asks nothing of the request
        - none where the earlier subscriber is being reduced: its reduction is abandoned for the
          tenant it gains
- `packages/core/tests/a-join-takes-back-what-was-written-off.test.js`
    - the digest a join is held to
        - moves with ${what}
        - stays whatever order a store reads the invoices in
        - moves with what the subscriber joined brings written off, and stays whatever its order
        - tells what the earlier subscriber has from what the one joined brings
- `packages/nest/tests/an-operator-joins-a-returning-customer.test.js`
    - the operator joins a returning customer's subscriber into the one it had
        - the preview puts both side by side and says what moves, is replaced and corrected
        - the preview says which payment methods go out of use, and which take over
        - the join answers the subscriber everything moved to, and both records say so
        - the list marks a subscriber joined with the one it was joined into
        - is announced and served only where joins are on
    - a join whose preview changed
        - is shown as it stands once the transaction that refused it is over, still for every tenant
        - is not tried again where the new preview cannot be read
    - a join is refused
        - without a reason, before anything about the subscribers is asked
        - where the operator declares another legal entity
        - into itself
        - into a subscriber that still has a live tenant, naming it
        - from a subscriber without a live tenant
        - for a subscriber joined already, either way
        - as invalid where it keeps written off an invoice of which nothing is, and nothing moves
        - for a subscriber nobody keeps
        - where what it would do changed since the preview, with the preview as it stands
    - a subscriber joined
        - takes no correction of its identity or its business status
- `packages/ui-vue/tests/component/an-operator-joins-a-returning-customer.test.ts`
    - joining a returning customer's subscriber into the one it had
        - is offered on a subscriber with a live tenant where joins are served, and nowhere else
        - finds the earlier subscriber, shows both with what moves and changes, and joins them as
          confirmed
        - says where this subscriber brings no payment method that none is in use afterwards
        - a join refused while a tenant of either subscriber is being deleted says so in words
        - a record joined into another says where everything went, leads there, and takes no
          correction
        - the earlier record names the subscribers joined into it, leading to each
- `tests/a-changed-join-preview-reaches-the-dialog.test.js`
    - the preview a refused join carries
        - is read by the dialog where the platform puts it

<!-- END proof -->

### SC-ADM-050 — A join moves everything in one step, and a subscriber joined is given nothing afterwards

🟢 💰 Every row of every table that names the subscriber joined — its tenant link, contracts, charges,
invoices, payments, credits, refunds, reversals, cases to reconcile, payment methods, checks of its
VAT number, corrections, changes of its tax origin and the records of its deleted tenants — moves to
the earlier subscriber in one transaction, or nothing does: a table that would move other rows than
were counted, as a row-level policy hiding rows from the platform would make it, leaves nothing
written. The join is recorded, with its reason and the digest of what was decided, in the same
transaction, and in the audit log after it. Both subscribers' rows are held for the whole of it. A
charge run, an invoice run or a payment that read which subscriber a row belongs to before the join
and writes it while the join runs waits for the join, is refused, and writes the row at the earlier
subscriber on its next attempt: the database refuses a row for a subscriber joined
(`1.0-a-subscriber-is-joined.postgres.sql`), and the platform does not start joining beside a
database that lacks that guard. A schema that leaves `SubscriberJoin` out offers no join.

_Source:_ #335 (decided 2026-10-25 and 2026-10-28) · #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-join-beside-another.integration.test.js`
    - a join takes turns with what else writes the rows it moves, against PostgreSQL
        - a payment of the returning customer first: the join waits for the chain
        - the join first: the payment waits, and is recorded at the earlier subscriber
        - a refund first: the join waits for the credits
        - the join first: the refund waits, is refused, and lands at the earlier subscriber
          delivered again
        - a reversal first: the join waits for the chain
        - the join first: the reversal waits, is refused, and lands at the earlier subscriber
          delivered again
        - a reversal given back first: the join waits for the chain
        - the join first: the giving back waits, is refused, and lands at the earlier subscriber
          delivered again
        - a change of contract between its writes: the join waits for the contract
        - the join first: the change of contract waits, is refused, and is written at the earlier
          subscriber made again
        - a cancellation between its turns: the join waits at the account, and neither is aborted
        - the join first: the cancellation waits, and makes its turn again at the earlier subscriber
        - a payment method confirmed, held before it is recorded: the join waits for the subscriber
        - the join first: the confirmation waits, and records the payment method at the earlier
          subscriber
        - a payout first: the join waits for the credit
        - the join first: the payout waits, is refused for the subscriber joined, and is recorded
          from the earlier one
- `packages/adapter-drizzle/tests/integration/persistence-contract.integration.test.js`
    - a join says what would let a subscriber joined be given a row
        - names a table whose trigger does not fire, and none where every one does
- `packages/adapter-prisma/tests/integration/a-join-beside-another.integration.test.js`
    - a join takes turns with what else writes the rows it moves, against PostgreSQL
        - a payment of the returning customer first: the join waits for the chain
        - the join first: the payment waits, and is recorded at the earlier subscriber
        - a refund first: the join waits for the credits
        - the join first: the refund waits, is refused, and lands at the earlier subscriber
          delivered again
        - a reversal first: the join waits for the chain
        - the join first: the reversal waits, is refused, and lands at the earlier subscriber
          delivered again
        - a reversal given back first: the join waits for the chain
        - the join first: the giving back waits, is refused, and lands at the earlier subscriber
          delivered again
        - a change of contract between its writes: the join waits for the contract
        - the join first: the change of contract waits, is refused, and is written at the earlier
          subscriber made again
        - a cancellation between its turns: the join waits at the account, and neither is aborted
        - the join first: the cancellation waits, and makes its turn again at the earlier subscriber
        - a payment method confirmed, held before it is recorded: the join waits for the subscriber
        - the join first: the confirmation waits, and records the payment method at the earlier
          subscriber
        - a payout first: the join waits for the credit
        - the join first: the payout waits, is refused for the subscriber joined, and is recorded
          from the earlier one
- `packages/adapter-prisma/tests/integration/persistence-contract.integration.test.js`
    - a join says what would let a subscriber joined be given a row
        - names a table whose trigger does not fire, and none where every one does
        - names a model the client was generated without, which it would leave rows in
- `packages/core/tests/a-join-starts-only-where-every-trigger-guards-it.test.js`
    - nothing is named where every trigger fires
    - the subscribers' own table is named where its trigger does not fire
    - every table whose trigger does not fire is named, the subscribers first
- `packages/nest/tests/an-operator-joins-a-returning-customer.test.js`
    - a join the database aborts
        - is tried once more, and recorded once
        - a second time, is answered with what aborted it, and nothing is recorded
        - is not tried again where the platform refuses it
    - a payment method confirmed on a form opened before the join
        - is recorded for the subscriber it was joined into, and is the one in use there
        - is recorded there where the join moved the setup while the confirmation waited for it
        - follows the earlier subscriber where it was joined in turn into one before it
        - is refused where the session is another subscriber's, joined or not
    - a change of a subscriber that waited for its join
        - made by the tenant's user${where}, lands at the subscriber it was joined into
        - made by the operator, is answered as a change of a joined subscriber is
        - that failed for another reason, is passed on as it failed
    - joining subscribers
        - turned on without anywhere to join them, refuses to start, saying so
        - refuses to start beside a database that would let a join leave rows behind
- `packages/nest/tests/an-operator-reads-and-pays-out-a-credit.test.js`
    - a payout the operator records
        - of a credit a join moved while the payout waited for it is refused for the subscriber
          joined, and nothing is written
        - from the record of a subscriber joined before it was read is refused as every change of
          one is, and nothing is written
    - the route
        - where joins are kept, refuses a payout from the record of a subscriber joined as the
          composed platform does
- `tests/every-table-that-names-a-subscriber-is-guarded-against-a-join.test.js`
    - the fragments are read: some models name a subscriber
    - every model that names a subscriber is in the list a join moves, under its table
    - the join migration guards every table in that list, and no other

<!-- END proof -->

### SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off

🟢 💰 Before a returning customer is joined to the subscriber it had
(`SC-ADM-027`), the preview names each invoice of that subscriber with something written off: its
number, the amount and the day, and that it is owed again after the join, collected with the payment
method in use, and holds the tenant back until it is paid (`SC-PRIC-104`). The operator may keep any
of them written off, each with a written reason judged as a cancellation's is (`SC-ADM-059`), in the
record and on the command line alike; the others are taken back with the join (`SC-PRIC-125`). What
was kept is part of the join's record and of the audit record, and the invoice itself gets no entry,
since nothing about it changed. An invoice kept at an earlier join, and not taken back in full since,
is shown with the reason given then, and the operator decides about it again. A join is refused, and
nothing is written, where it keeps an invoice without a reason or one that has nothing written off.

_Source:_ #339 (decided 2026-12-15)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-join-beside-another.integration.test.js`
    - a join takes turns with what else writes what stands written off, against PostgreSQL
        - a late payment after a join that kept the invoice written off settles it, taken back by
          the payment
- `packages/adapter-prisma/tests/integration/a-join-beside-another.integration.test.js`
    - a join takes turns with what else writes what stands written off, against PostgreSQL
        - a late payment after a join that kept the invoice written off settles it, taken back by
          the payment
- `packages/cli/tests/a-join-on-the-command-line-keeps-what-is-written-off.test.js`
    - the preview names what is written off
        - without --keep-written-off: each invoice taken back, an earlier keeping with its day in
          the zone, and that nothing is kept
        - with --keep-written-off: that one stays written off with its reason, the other is taken
          back
        - says nothing of it where nothing is written off on either side
        - names what the subscriber joined brings where the earlier one has nothing written off
    - the join keeps what --keep-written-off names
        - repeated, it keeps each invoice it names and takes the rest back, and says so after
        - without it, the join is asked to keep nothing, and reads no preview first
        - the command takes the option once per invoice
    - --keep-written-off is refused
        - ${why}, before anything is asked
        - naming an invoice twice, as the platform refuses it
        - with ${why}, as the platform refuses it
        - a reason of the longest length is kept
        - naming an invoice the earlier subscriber has nothing written off of, before the second
          factor
- `packages/core/tests/a-join-reads-what-stands-written-off.test.js`
    - what an earlier join kept written off
        - carries the reason and the moment of the join that kept it
        - kept twice: the reason of the later join, whatever order they are read in
        - and what became of the write-off since › nothing: the reason given then is shown
        - and what became of the write-off since › part of it taken back by money: still shown, for
          the rest
        - and what became of the write-off since › another part written off: still shown
        - and what became of the write-off since › taken back in full, by money or by a join, and
          written off again: not shown, whatever order a store reads the entries in
        - and what became of the write-off since › taken back in full and written off again before
          the join that kept it: shown
        - and what became of the write-off since › kept again once it was written off again: the
          later reason, and none where that one is over too
        - and what became of the write-off since › written off at the moment of the join is what the
          join kept; a moment later is not
        - and what became of the write-off since › entries of one moment count in the order a store
          lists them, by their ids
        - and what became of the write-off since › cents add up without a remainder: taken back in
          three parts is taken back in full
        - none for an invoice a join did not keep, though it kept others
        - a join that kept nothing is read as keeping nothing
        - each invoice kept with its reason, read back as written
        - stops the read at ${what}, naming the join
- `packages/core/tests/a-join-takes-back-what-was-written-off.test.js`
    - the operator keeps an invoice written off at a join
        - with the reason given, trimmed; the others are taken back
        - what a reversal opened beside it is not the keeping’s, and stays owed
        - one kept at an earlier join is taken back unless it is kept again
    - a join that keeps an invoice written off is refused
        - ${what}, naming the invoice and the longest reason
        - not for a reason of the longest length
        - for an invoice of which nothing stands written off, naming it as given
        - for ${what} given instead of a list, naming what was given
        - for an invoice named twice, even with the same reason
        - by the first in the list that does not hold
        - only after what the operator declared and what the subscribers are
        - not where it keeps nothing, or each named once with its reason
- `packages/nest/tests/a-join-names-and-keeps-what-is-written-off.test.js`
    - the preview of a join names what stands written off
        - each invoice of the earlier subscriber with its number, amount, day and what is owed
          beside it
        - nothing where nothing stands written off
        - an invoice kept at an earlier join with the reason given then, for the operator to decide
          again
        - the invoice the subscriber joined brings kept written off, which moves with it as it is
    - a join of a subscriber with something written off
        - takes back every invoice the operator does not keep, an empty list as none
        - keeps the one the operator keeps, with its reason trimmed, and takes back the others
        - keeps every one the operator keeps, and takes back nothing then
        - is refused where a write-off moved after the preview, with the preview as it stands, and
          nothing is written
        - is refused with the preview as it stands where an invoice the operator keeps was paid
          after the preview
        - is refused with the preview as it stands before what it keeps is judged, whatever that is
        - is refused for what it keeps where nothing changed since the preview
        - is refused for its reason and for what the subscribers are before either
    - a join that keeps an invoice written off is refused as invalid, and nothing is written
        - where
        - without a join reason that is text, as without one
    - the audit log of a join with something written off
        - records each invoice taken back with its number, amount and day, and the kept one in the
          join with its reason, once committed
        - names nothing kept and records no taking back where nothing stands written off
        - records nothing where the transaction does not commit
    - the body of a join declares the invoices kept written off
        - each with its invoice and reason, which the join judges itself
        - as a list of objects, and nothing else under it
- `packages/nest/tests/an-operator-joins-a-returning-customer.test.js`
    - a join is refused
        - as invalid where it keeps written off an invoice of which nothing is, and nothing moves
- `packages/nest/tests/what-follows-a-join-for-what-was-written-off.test.js`
    - an invoice a join took back
        - is collected by card in the next run with the payment method the customer brought, though
          entered before the reversal was decided
        - is announced as a direct debit and collected on the day the announcement names
        - holds the tenant back from the next run until it is paid, and lets it go once it is
        - is collected where it was issued without a payment method and the one the customer brought
          is older than the invoice
        - is not collected of its own where the reversal was decided at the moment of the join or
          after it
        - is not written off again while the tenant is live
        - is cancelled as any open invoice is
    - an invoice a join kept written off
        - asks nothing of the tenant: no run collects it, paying now starts nothing, and nothing
          holds the tenant back
        - is not cancelled
        - reaches the tenant as one with nothing to pay, and no answer to it names the amount, the
          day or why
- `packages/ui-vue/tests/a-join-keeps-what-the-operator-keeps-written-off.test.js`
    - what the dialog chooses for each invoice written off
        - none where nothing is written off
        - one never kept is owed again by default, and the join keeps nothing
        - one an earlier join kept is kept by default, with the reason given then
        - a preview shown anew keeps what was chosen for an invoice it still names, drops the rest,
          and offers a new one by default
    - an invoice kept written off needs a reason of one line
        - ${JSON.stringify(reason.slice(0, 20))}… is ${problem}, and nothing is sent
        - one of the longest length is sent, trimmed
        - one owed again asks for none, whatever its field held
        - the field says why, in both languages
    - an invoice written off, in words
        - names its number, the amount in its currency and the day
        - names what it owes beside it and the day and reason an earlier join kept it
    - a join refused because its preview changed
        - carries the preview as it stands now
        - hands the dialog the preview as it stands now, and says so in words
        - passes any other refusal on as it came, and shows nothing anew
- `packages/ui-vue/tests/component/an-operator-joins-a-returning-customer.test.ts`
    - a join names what was written off, and the operator may keep an invoice written off
        - names no invoice written off where there is none
        - one invoice is owed again by default, named with its amount and day, and the join keeps
          nothing
        - keeping one written off asks for its reason at the field, and sends it
        - one an earlier join kept comes kept, with the reason and the day of then, and what it owes
          beside it
        - what this subscriber brings kept written off is only named
        - each invoice is a group of its own, named for a screen reader
        - a preview that changed before the join is shown anew, keeping what was chosen, and the
          join goes with its digest and is made
- `examples/notesapp/tests/integration/a-returning-customer-is-asked-for-what-was-written-off.integration.test.mjs`
    - a customer of the notes app comes back after its invoice was written off, on PostgreSQL
        - joined as it stands, the invoice is owed again and collected with the card it brought
        - joined with the invoice kept written off, nothing is asked of it, and it is not told why
- `examples/notesapp/tests/the-notes-app-cli-marks-its-installation.test.mjs`
    - the notes app's command line
        - joins subscribers keeping an invoice written off, as often as the option is given

<!-- END proof -->

### SC-ADM-051 — An invoice in the record names its replacement and says where its payment stands

🔵 _(Superseded on 2026-12-21 by `SC-ADM-067`.)_ 💰 Beside what it corrects and what cancelled it
(`SC-ADM-040`), each invoice in the subscriber's record names the replacement that took its place,
and says where its payment stands: open; overdue from the day after its due date; open in part, with
what is still owed of its total; paid on the day the last of it arrived; its payment reversed on a
day, and open again. An invoice whose total is negative is to be refunded until the credit it gave
rise to is paid out in full, and refunded on the day the last of it left. A payment a cancellation
moved into the replacement arrived on the day it was paid, not on the day it was moved. An invoice
cancelled and a cancellation invoice say nothing of a payment, as neither is paid. The days are the
installation's (`SC-ADM-048`), and the tenant's list reads the standing by the same rule
(`SC-UI-024`).

_Source:_ #336 (decided 2026-11-02)

### SC-ADM-067 — An invoice in the record names its replacement and says where its payment stands

🟢 💰 Beside what it corrects and what cancelled it (`SC-ADM-040`), each invoice in the subscriber's
record names the replacement that took its place, and says where its payment stands: open; overdue
from the day after its due date; open in part, with what is still owed of its total; paid on the day
the last of it arrived; its payment reversed on a day, and open again; written off on a day, with the
amount, where nothing else of it is still owed (`SC-PRIC-125`). An invoice whose total is negative is
to be refunded until the credit it gave rise to is paid out in full, and refunded on the day the last
of it left. A payment a cancellation moved into the replacement arrived on the day it was paid, not
on the day it was moved. An invoice cancelled and a cancellation invoice say nothing of a payment, as
neither is paid. The days are the installation's (`SC-ADM-048`), and the tenant's list reads the
standing by the same rule (`SC-UI-024`), except that an invoice written off is shown there as one
with nothing to pay, without the day, the amount or the reason.

_Source:_ #336 (decided 2026-11-02) · #339 (decided 2026-12-20)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-nobody-will-pay-is-written-off.test.js`
    - an invoice written off
        - for all it owes stands written off on the day, for its total
        - after a payment in part stands written off for the rest
        - is open again by what a reversal opened, and only that is owed
        - a second time for what a reversal opened stands written off in full, on the day of the
          later write-off
        - whose reversal the gateway gave back owes nothing again, and the write-off stands
        - in full after a reversal, then given back, stands written off for what money did not
          settle
        - and paid in part late stands written off for what the payment did not settle
        - and paid late in full is paid on the day the money arrived
        - after a reversal, and paid late beyond what was open, stands written off for what is left
        - paid late in full and reversed then is owed in full again
        - does not move another invoice of the subscriber
- `packages/core/tests/an-invoice-says-where-it-stands.test.js`
    - an invoice nothing has settled
        - due ${dueDate} and read on 2026-07-10 is ${overdue ? '' : 'not '}overdue
    - an invoice settled in part
        - is open with what it still owes
        - is overdue in part once its due date has passed
        - by a cent is still open, in cents
    - an invoice paid
        - is paid on the day its payment arrived, the installation’s day
        - in UTC on the UTC day of the same moment
        - in two parts, on the day the second arrived, whatever order the store read them in
        - more than in full, on the day of the payment that brought it there
    - an invoice whose payment was reversed
        - is open again, reversed on the day the reversal was recorded
        - and is overdue once its due date has passed
        - is paid again on the day the gateway gave the reversal back
        - is paid again on the day another payment arrived
    - an invoice cancelled and replaced
        - names the cancellation invoice and the replacement, and says nothing of a payment
        - cancelled without a replacement names none
        - the cancellation invoice says nothing of a payment, though its total is negative
        - the replacement is paid on the day the payment moved into it arrived
        - moved in two shares at one moment, read ${order}, is paid on the day the second arrived
        - the replacement owes what the moved payment did not cover
        - a replacement cancelled in turn names both of its own
    - an invoice whose total is negative
        - is to be refunded in full while no credit of it is read
        - is to be refunded with what its credit still holds
        - is refunded on the day the operator recorded the payout for, not the day it was entered
        - is refunded on the installation’s day of a refund the gateway reported
        - is to be refunded again where the refund failed
        - is refunded on the day of the payout that followed a failed refund
        - is refunded on the latest day money left, whatever order the payouts were entered in
        - takes no day from a refund that failed, though it was recorded after the payout
        - takes no day from a reversal the gateway gave back
        - takes no credit of another origin for its own
    - the invoices of a subscriber
        - an invoice of nothing says nothing of a payment
        - are returned in the order given, each with its own settlements only
- `packages/nest/tests/an-operator-reconciles-what-matched-nothing.test.js`
    - where each of a subscriber's invoices stands
        - is paid on the installation’s day its payment arrived, and open and overdue past its due
          date
        - names one issued in a test operation as one, and one issued live as live
        - names the replacement of an invoice cancelled, which says nothing of a payment
- `packages/nest/tests/the-record-reads-what-is-written-off.test.js`
    - the subscriber’s record of an invoice written off
        - lists the entry beside it, with its day, amount and reason, and owes nothing
        - lists no entry beside an invoice nothing of which was written off
        - shows what a reversal opened again, and a write-off of it is confirmed against that amount
    - the tenant’s list of an invoice written off
        - says nothing is to pay for it, names neither amount nor day nor the write-off, and counts
          it among nothing owed
- `packages/nest/tests/what-follows-a-join-for-what-was-written-off.test.js`
    - an invoice a join kept written off
        - reaches the tenant as one with nothing to pay, and no answer to it names the amount, the
          day or why
- `packages/ui-vue/tests/an-invoice-says-where-its-payment-stands.test.js`
    - an invoice cancelled
        - names its replacement after the cancellation invoice
        - names none where no replacement took its place, or the list does not know it
    - where an invoice's payment stands
        - reads ${JSON.stringify(en)} where ${why}
        - its sentences never call a credit a Gutschrift
    - the download of an invoice
        - is named a test invoice’s for one issued in a test operation, in both languages
        - is named as before for one issued live
- `packages/ui-vue/tests/component/an-operator-reads-where-each-invoice-stands.test.ts`
    - the invoices in a subscriber’s record
        - an invoice cancelled names what cancelled it and what replaced it, and no payment
        - an invoice paid says on which day, written as the record writes days
        - an invoice paid in part past its due date says what it still owes of its total
    - an invoice in a subscriber’s record issued in a test operation
        - is named a test beside its number and in its download, and one issued live as before

<!-- END proof -->

### SC-ADM-057 — An application with its own administration gets the operator's billing pages

🟢 An application that serves its own pages for tenants, users,
the audit log and subscriptions turns the platform's administration on without its generic
routes, and keeps every route of its own. The operator's billing pages — the invoice register
and documents, the cancellation, the contracts, the subscriber's record and account, the open
items, the credits and the reconciliation — are served all the same, and ask the application
for no more than finding a tenant by its identifier and by its slug.

_Source:_ #338 (decided 2026-11-14, autohauspro#883 D8)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-application-with-its-own-administration-gets-the-billing-pages.test.js`
    - an application with its own administration gets the billing pages
        - the switch takes away the seven generic routes and keeps every other one
        - without the switch, the seven generic routes are mounted
        - the application's own GET admin/tenants starts beside them on Fastify
        - with the platform's controller mounted, the same route refuses to start on Fastify
        - a full port with the switch starts as well
        - the contracts read their tenants through the application's lookup
        - the tenant's subscriber is found through the application's lookup by slug
        - a generic read asked of the two-method lookup says what it needs
        - without a lookup and without the bundle, the start is refused naming the two methods

<!-- END proof -->

### SC-ADM-059 — A cancellation's reason and delivery address are judged by the platform alone

🟢 The reason a cancellation is given — present, of one line, at most
`INVOICE_CANCELLATION_REASON_MAX_LENGTH` characters once trimmed — and the address it is delivered to
— text shaped as an email address, at most `SUBSCRIBER_INVOICE_EMAIL_MAX_LENGTH` characters once
trimmed — are judged where the cancellation settles them, so they hold the same over the route,
behind a `ValidationPipe` or without one, and from the command line (`SC-ADM-020`). A reason that
does not hold is refused with `SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID`, naming the bound,
and an address with `SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID`: the route declares both without
judging them, so neither is answered with a `400`. The cancellation dialog stops each input at the
same bound.

_Source:_ #524 (decided 2026-11-23)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-reason-on-an-invoice-is-one-line.test.js`
    - a reason written on an invoice
        - is kept trimmed
        - is missing where ${what} is given
        - of a write-off has the bound a cancellation has
        - of ${length} characters is ${problem ?? 'kept'}
        - counts a character outside the basic plane as two, as a cancellation always has
        - holding ${what} is not one line
- `packages/nest/tests/an-operator-cancels-an-invoice.test.js`
    - what an operator gives a cancellation
        - with ${why} is left to the cancellation, which settles it
    - a cancellation behind the application's pipe is judged by the platform alone
        - takes a reason at its bound and an address at the longest one can be, trimmed
        - refuses a reason ${why} with the platform's own answer
        - refuses an address ${why} with the platform's own answer
- `packages/nest/tests/an-operator-writes-off-what-an-invoice-owes.test.js`
    - the reason a write-off gives
        - is refused ${what}, with 422 and the bound
        - is kept as written at the bound
- `packages/ui-vue/tests/component/an-operator-cancels-an-invoice.test.ts`
    - an invoice cancelled from the subscriber’s record
        - stops the reason and the address to deliver to where the platform would refuse them

<!-- END proof -->

### SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown

🟢 🔒 The operator writes off what an invoice still owes from the
subscriber's record, with the second factor and a reason judged as a cancellation's is
(`SC-ADM-059`), whether or not the application installs a `ValidationPipe`. The record shows what
the invoice still owes, and the write-off is confirmed against that amount: where a payment, a
reversal or a cancellation moved it since, it is refused with the amount the invoice owes now. It is
refused while the subscriber has a live tenant or the deletion of one of its tenants is under way,
while a collection of the invoice or of one it replaced is on its way, and for an invoice that owes
nothing, whether paid, cancelled, a cancellation invoice or written off for all it owes; a
collection only planned is withdrawn with it. What a reversal opened again after a write-off is
written off by an entry of its own. The record lists each write-off and each taking back of one
(`SC-PRIC-125`), and the reason is part of the entry and of the audit record.

_Source:_ #339 (decided 2026-12-15)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-reason-on-an-invoice-is-one-line.test.js`
    - a reason written on an invoice
        - is kept trimmed
        - is missing where ${what} is given
        - of a write-off has the bound a cancellation has
        - of ${length} characters is ${problem ?? 'kept'}
        - counts a character outside the basic plane as two, as a cancellation always has
        - holding ${what} is not one line
- `packages/core/tests/an-invoice-nobody-will-pay-is-written-off.test.js`
    - the operator writes off what an invoice still owes
        - once nothing stands in the way, confirmed against the amount shown
        - a cent, where a cent is what it owes
        - what a reversal opened after an earlier write-off, as an entry of its own
        - not for an invoice ${what}, which owes nothing
        - again for a write-off taken back, which is owed again
        - not while the deletion of a tenant of its subscriber is under way
        - not while its subscriber has a live tenant
        - not while a collection of it, or of one it replaced, is on its way
        - not against ${typeof shown === 'string' ?
        - not against the whole amount shown once a reversal opened only part of it
    - a write-off refused for more than one thing names the first in its order
        - what
- `packages/nest/tests/an-operator-writes-off-an-invoice-over-the-route.test.js`
    - what an operator gives a write-off
        - with ${why} is left to the write-off, which settles it
    - a write-off behind the application's pipe, or none, is judged by the platform alone
        - ${behind}, takes a reason at its bound, trimmed, and the amount shown to the cent
        - ${behind}, refuses a reason ${why} with the platform's own answer, writing nothing
        - ${behind}, refuses the amount shown ${why} with what the invoice owes now
        - ${behind}, refuses an invoice it does not hold, another installation's, as none, writing
          nothing
        - behind the pipe, refuses a field it does not declare, writing nothing
        - without a pipe, leaves a field it does not declare unread: what is written off is what is
          owed
    - the write-off route
        - writes it off and records it under the operator, with the amount, the day, the reason and
          the collection withdrawn
        - records nothing where the write-off is refused
        - writes off and records inside the bypass of the tenants' row-level policy
- `packages/nest/tests/an-operator-writes-off-what-an-invoice-owes.test.js`
    - the operator writes off what an invoice still owes
        - as an entry of its own with the day, the amount and the reason, the invoice as it was
          issued
        - on the day the installation’s zone has begun, not the day of UTC
        - partly paid, exactly what is still owed, the payment left standing
        - withdraws a collection of it only planned
        - of one subscriber leaves another subscriber’s invoice, live tenant and deletion alone
        - takes the turn of the subscriber’s account before the turn of the invoice’s chain, on one
          transaction
    - a write-off whose invoice a join moved before its turn
        - takes the turn of the subscriber it was moved to, once, and is decided for that one
        - moved to a subscriber whose tenant’s deletion is under way, is refused for that deletion
        - moved to a subscriber with no live tenant either, is written off in that one’s turn
        - moved again before the second turn, is refused as an invoice of a live tenant, nothing
          written
    - a write-off refused
        - for no such invoice, with 404
        - while its subscriber has a live tenant
        - while the deletion of one of its subscriber’s tenants is ${state}
        - not for a deletion of its subscriber’s tenant that is complete
        - while a collection of it is on its way at the gateway
        - for a replacement while a collection of the invoice it replaced is on its way
        - where a payment came since the amount was shown, naming what it owes now
        - shown ${shown} than it owes
        - for an invoice paid in full
        - for an invoice cancelled, and for its cancellation invoice
        - for an invoice written off for all it owes, as the second of two operators finds it
    - the reason a write-off gives
        - is refused ${what}, with 422 and the bound
        - is kept as written at the bound
- `packages/nest/tests/the-record-reads-what-is-written-off.test.js`
    - the subscriber’s record of an invoice written off
        - lists the entry beside it, with its day, amount and reason, and owes nothing
        - lists no entry beside an invoice nothing of which was written off
        - shows what a reversal opened again, and a write-off of it is confirmed against that amount
- `packages/nest/tests/what-follows-a-join-for-what-was-written-off.test.js`
    - an invoice a join took back
        - is not written off again while the tenant is live
- `packages/ui-vue/tests/an-operator-writes-off-an-invoice.test.js`
    - the invoices a write-off is offered at
        - ${what}: ${offered ? 'offered' : 'not offered'}
    - the request what the operator entered makes
        - the reason trimmed, confirmed against the amount shown
        - with ${what}: ${askable ? 'asked' : 'not asked yet'}
    - the amount a refusal says the invoice owes now
        - is read where the amount moved since it was shown
        - is not read from ${what}
    - the subscribers descriptor
        - writes off with the second factor and the amount shown, the invoice escaped
    - where writing off is offered
        - not while the subscriber has a live tenant
        - not at an invoice that owes nothing still pursued
    - writing off an invoice
        - shows what the record showed it owes, and the credit held open in its currency
        - asks nothing of an input that gives no reason
        - asks nothing while no dialog is open
        - is confirmed behind the second factor against the amount shown, announced, and read again
        - stepped back from at the second factor writes nothing off, and the dialog stays
        - refused because the amount moved shows what the invoice owes now, where the record cannot
          be read again
        - confirmed again after such a refusal, is confirmed against the new amount
        - refused ${what}, has the record read again once and is confirmed against what it reads
        - refused for an invoice that ${what}, can be confirmed no more, and asks nothing
        - refused with an amount the record could not be read after, follows the record once it is
          read
        - refused with an amount newer than what the record still holds, shows the newer one
        - sends the amount that stood in the dialog when it was confirmed, though the record is read
          meanwhile
        - reads the record again where the operator asks for it, and asks nothing else
        - refused otherwise rejects with the refusal, and keeps the amount shown
        - for the invoice it was confirmed on, though another is opened during the second factor,
          which stays open
        - refused for an invoice no longer on screen leaves the amount of the one on screen
        - closed, shows nothing and forgets the amount
- `packages/ui-vue/tests/component/an-operator-writes-off-an-invoice.test.ts`
    - the invoices in the record of a former customer
        - offer no write-off while a tenant of the subscriber lives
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

<!-- END proof -->

### SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open

🟢 💰 From the subscriber's record, for an invoice that still owes
something not written off (`SC-PRIC-125`) and is neither cancelled nor a cancellation invoice, while
the subscriber has no live tenant and none of its tenants' deletions is under way, and while no
payment of the invoice, or of one it replaced, is on its way, the operator has SaaSiCat mail a link
through the invoice mail: to the address given with the cancellation that issued the invoice, or
else to the invoice email the subscriber keeps (`SC-PRIV-032`). Where there is neither, or the
invoice is in another currency than the installation's, none is mailed, and the refusal says which.
Unlike the link of an invoice's own message (`SC-PRIC-094`), anyone holding this one can use it, and
what it can do is bounded (`SC-SEC-021`). The link is the platform's, not the gateway's, and can be
used to the end of the fourteenth day after it was sent, in the installation's zone; the mail is
handed that day and the record names it, and the record shows when each link was sent, whether its
mail went out, and each page opened for the invoice. Sending again mails a new link, and the earlier
ones stay usable to their own end.

Each use leads to the one page the gateway holds open for the invoice, or opens one for what the
invoice still owes and is not written off at that moment, checked as the sending was, so two links
or two uses never open a second page while one can be paid or a payment made on it is on its way.
None is opened either while a page of an invoice it replaced can be paid: a payment there settles
this one too, and nobody is led to that page, which asks for the amount of the other invoice. A page
that is open already stays reachable by the link where the subscriber has a tenant again or a
deletion began since, because nothing else collects the invoice meanwhile (`SC-PRIC-127`). A page
nobody is known to have paid on, and that the gateway says nothing about until seven days past its
time, counts as ended, and a payment on it reported later is recorded all the same.

A payment made on a page is recorded once, as a collection's is (`SC-PRIC-029`), settles the invoice
the same way, and keeps the reversal period of the payment method chosen on the page (`SC-CFG-039`).
While a link of the invoice whose mail went out can be used, a page of it or of an invoice it
replaced can be paid, or a payment made on one is on its way, the invoice is not written off
(`SC-ADM-064`), and the refusal says which of the three it is and, of a link or a page, until when.
Where the gateway does not say what became of a page whose time is over, the invoice is not written
off either. Without an invoice mail, or without `config/saas.yaml#payments.invoicePaymentLink`, the
record offers no link.

_Source:_ #339 (decided 2026-11-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-page-payment-beside-another.integration.test.js`
    - a payment made on a page takes turns with what else writes the chain, against PostgreSQL
        - a payment nobody reported: a write-off has it recorded first, and is refused for it
- `packages/adapter-drizzle/tests/integration/a-payment-link-beside-another.integration.test.js`
    - a payment link takes turns with what else writes the account or the chain, against PostgreSQL
        - a join first: the sending waits, and is refused for the tenant the join gave
        - the sending first: the join waits, and the link stays mailed
        - a join moving the invoice: the sending takes the turn of the account it moved to
        - a payment first: the sending waits, and is refused for what the payment settled
        - a second link waits for the first, and is mailed beside it
        - a second use of a link waits for the first, and both lead to its page
        - five uses of a link at once open one page
        - a payment first: the use waits, and says that the invoice is paid
        - a join first: the use waits, and leads to no page
        - the use first: the sending of another link waits, and is mailed
        - the sending of another link first: the use waits, and leads to its page
        - the sending first: a write-off waits, and is written while the link is still being mailed
        - a write-off first: the sending waits, and is refused for an invoice written off
        - a link mailed: a write-off is refused, naming its last day
        - the use first: a write-off waits, and is refused for the page that is opened
        - a write-off first: the use waits, and leads to no page
- `packages/adapter-prisma/tests/integration/a-page-payment-beside-another.integration.test.js`
    - a payment made on a page takes turns with what else writes the chain, against PostgreSQL
        - a payment nobody reported: a write-off has it recorded first, and is refused for it
- `packages/adapter-prisma/tests/integration/a-payment-link-beside-another.integration.test.js`
    - a payment link takes turns with what else writes the account or the chain, against PostgreSQL
        - a join first: the sending waits, and is refused for the tenant the join gave
        - the sending first: the join waits, and the link stays mailed
        - a join moving the invoice: the sending takes the turn of the account it moved to
        - a payment first: the sending waits, and is refused for what the payment settled
        - a second link waits for the first, and is mailed beside it
        - a second use of a link waits for the first, and both lead to its page
        - five uses of a link at once open one page
        - a payment first: the use waits, and says that the invoice is paid
        - a join first: the use waits, and leads to no page
        - the use first: the sending of another link waits, and is mailed
        - the sending of another link first: the use waits, and leads to its page
        - the sending first: a write-off waits, and is written while the link is still being mailed
        - a write-off first: the sending waits, and is refused for an invoice written off
        - a link mailed: a write-off is refused, naming its last day
        - the use first: a write-off waits, and is refused for the page that is opened
        - a write-off first: the use waits, and leads to no page
- `packages/core/tests/a-payment-link-is-mailed.test.js`
    - a payment link can be used
        - ${what}: through ${usableThrough}
        - through a whole last day, as a reversal period of as many days ends
        - to the last moment before its end, and not at it
    - the operator has a payment link mailed
        - what
    - no payment link is mailed
        - for an invoice ${what}, which owes nothing
        - while its subscriber has a live tenant
        - while the deletion of a tenant of its subscriber is under way
        - while ${what} is on its way
        - where neither a cancellation nor the record names an address
        - for an invoice in a currency the gateway accounts do not take, naming both
        - for the first reason in a fixed order, where more than one holds
- `packages/core/tests/an-invoice-still-payable-is-not-written-off.test.js`
    - the last day a payment link of an invoice can be used
        - is that of its one link
        - is that of the link usable longest, in whatever order they are read
        - is not that of the last one sent where an earlier one is usable longer
        - is named to the last moment before its end, and is none at it
        - is none where no link was mailed
    - until when a page of an invoice is open
        - is the end of its time, and the day of the last moment before it
        - ${what}, is through ${through}
        - of several in the chain, is that of the one open longest
        - its time over and the gateway asked about it, is when it may be asked again
        - its time over, is not over before the gateway said what became of it
        - being opened, is when its opening counts as given up, and none from then on
        - is none for one that is ${status}
    - a payment made on a page is on its way
        - while a page of the invoice, or of another of its chain, is pending
        - on none that is open, being opened or settled
    - an invoice that can still be paid by a link is not written off
        - while a link can be used, naming the last day
        - while a page is open, naming the day and the moment
        - while a payment made on a page is on its way
        - ${what}, it is
        - for more than one reason, it names the first: ${what}
- `packages/nest/tests/a-payment-link-is-followed.test.js`
    - a payment link followed
        - has the gateway open a page for what is owed, and leads there
        - partly paid, for what is still owed
        - written off in part, for what a reversal opened again
        - a hundred times while its page can be paid on, asks the gateway for nothing more
        - beside another of the same invoice, leads to the one page
        - leads to a page of its own invoice, whatever another subscriber owes
        - decides in the turn of the account and then of the chain, and has the gateway open the
          page outside it
    - a payment link followed by two at the same moment
        - ${who}, opens one page, and leads both there
        - in one process, holds one turn of the invoice for a hundred of them
        - is told to try again where the page the other opens is refused
    - a payment link followed once the time of its page is over
        - leads to another page once the gateway said that nobody paid
        - says that the invoice is paid where the gateway knows of a payment nobody reported
        - leads to the same page where the gateway still takes a payment on it
        - says to try again where the gateway does not say, and asks it once a minute
        - leads to another page where the gateway has not said for seven days
    - a page that did not open
        - since it ${how}, leads to the return page, and is asked for again a minute later
        - since the process that asked for it is gone, is given up for another
    - a page the gateway opened after something else became of it leads nobody there
        - its opening given up and another page open: to that one
        - and a payment made on it all the same is recorded, once, and settles the invoice
        - a payment on it reported first: to the return page, the invoice paid
        - ${what}: to the return page
    - a payment link that leads to no page
        - says that a payment made on a page is on its way
        - says that a payment is on its way while a collection is ${status}
        - says that the invoice is paid, once a payment on its page arrived
        - ${what}, says that it does not pay
        - for the invoice that cancels another, says that it does not pay
        - for an invoice cancelled beside its open page, says that it does not pay
        - while a deletion of its subscriber’s tenant is under way, says that it does not pay
        - for an invoice in another currency than the installation’s, says that it does not pay
        - is still used a millisecond before its end
        - is told apart from a return page’s own query and fragment
    - a payment link followed whose own page is open already
        - ${who}, still leads there, and to none once it is over
    - a payment link for an invoice that replaced another
        - says that a payment on the other’s page is on its way
        - leads to neither while the other’s page is ${status}
        - leads to a page of its own once the gateway said that the other’s is over
        - leads to neither where the gateway still takes a payment on the other’s
        - leads to its own page while one of the other is open beside it
- `packages/nest/tests/an-invoice-still-payable-is-not-written-off.test.js`
    - an invoice whose payment link can still be used is not written off
        - and the refusal names the last day, as a day a page writes its own way
        - to the last moment of that day, and is from the next one on
        - to the last day of the link usable longest, where several were mailed
        - whatever is mailed for the invoice of another subscriber
        - while the link of an invoice it replaced, which leads nowhere, does not count, its mail on
          record or not
    - a payment link nobody was mailed keeps no invoice from being written off
        - its mail having failed
        - its mail still on its way, and does once it went out
        - beside an earlier one that was, whose last day is named
    - an invoice somebody has a payment page of is not written off
        - while it can be paid on, naming the day and the moment, and asking nobody
        - while a payment made on it is on its way
        - while it is being opened, and is once its opening is given up
        - though it is a page of the invoice it replaced
        - and is where the page is ${status}
    - the gateway is asked about a page whose time is over before the invoice is written off
        - which is written off once it said that nobody paid
        - which owes nothing where it knows of a payment nobody reported
        - which is written off over no more than what is left after such a payment
        - which stays while it still takes a payment there, until it can be asked again
        - which stays with a refusal of its own where it does not say
        - which is written off where it has not said for seven days
        - and not where something else keeps it from being written off
        - outside every transaction, and what it said is read in the turn that writes
    - what an installation keeps says how an invoice can still be paid
        - nothing where it keeps no payment links: it is written off as ever
        - every link as mailed where it keeps no record of its mails
        - on the transaction of the invoice’s turn, whether a link was mailed included
        - past the policy that keeps tenants apart
        - to the write-off the platform composes, wherever a repository of links is wired
- `packages/nest/tests/an-operator-mails-a-payment-link-over-the-route.test.js`
    - the route a payment link is mailed by
        - ${behind}, answers the link with its last day, and records it under the operator
        - ${behind}, reads nothing a request sends along: the address is the platform’s to know
        - ${behind}, refuses an invoice it does not hold as none, and one it may not mail for with
          the reason
        - answers a mail that did not go out with 502, and records the link it wrote as not
          delivered
        - refuses ${who}, mailing nothing
    - where the mailing of a payment link is served, and the route the link leads to
        - with the block, the mail and the links of ${linksOf}, announced with its audit action
        - nowhere without the block, nor announced there
        - with the block and without ${without}, the start is refused and names it
- `packages/nest/tests/an-operator-mails-a-payment-link.test.js`
    - the operator mails a link for an invoice its deleted tenant left open
        - to the invoice email the subscriber keeps, with what is open and the last day it can be
          used
        - with a token of 256 random bits below the configured address, kept as its digest alone
        - at the configured address as a URL writes it
        - partly paid, for what is still open
        - written off in part, for what is not: what a reversal opened again
        - while a collection of it is only planned, which stays planned
        - while a page of it can be paid on
        - again, as another link with an end of its own, the earlier one left as it was
        - by two operators at once, as two links in two messages
        - for a replacement, to the address given with the cancellation, though the subscriber keeps
          another
        - for a replacement whose cancellation gave none, to the invoice email the subscriber keeps
        - decided and written in the turn of the account and of the chain, on one transaction, and
          mailed after it
        - inside the bypass of the tenants’ row-level policy, the message included
    - a payment link refused
        - for no such invoice, with 404
        - for an invoice paid
        - for an invoice written off
        - for an invoice cancelled, and for its cancellation invoice
        - for an invoice whose total is ${total}
        - while its subscriber has a live tenant
        - where a join moved it, before its turn, to a subscriber with a live tenant
        - while the deletion of its subscriber’s tenant is ${state}
        - while a collection of it is ${status}
        - while a payment made on a page of it is on its way
        - for a replacement while a payment made on a page of the invoice it replaced is on its way
        - for a replacement while a collection of the invoice it replaced is on its way
        - where there is no address to mail it to
        - for an invoice in another currency than the installation’s
        - where the file names no address for one, saying what is missing
    - a payment link whose mail did not go out
        - is written and answered as not delivered
        - is mailed by no run, today or once its claim went stale
        - in time is answered then, and recorded as delivered once the mail answers after all
        - where the record of it cannot be written, is neither mailed nor said to be
- `packages/nest/tests/the-record-reads-the-payment-links.test.js`
    - the subscriber’s record of an invoice a payment link was mailed for
        - lists each link, whether its mail went out, and nothing it could be used by
        - goes on saying a mail went out once whom it went to is forgotten
        - lists each page opened for it, the earlier one that ended with it, and no address of one
        - names neither where none was mailed or opened, and where the installation keeps none
        - names each invoice its own, in as many queries for two invoices as for one
- `packages/ui-vue/tests/an-operator-sends-a-payment-link.test.js`
    - the invoices a payment link is offered at
        - ${what}: ${offered ? 'offered' : 'not offered'}
    - whom the mail is said to go to
        - ${what}: ${said}
    - what became of a page
        - one ${what}: ${state}
        - what waits for the operator is marked as such: a link not mailed, a page not opened
    - the links and pages listed beside an invoice
        - are none where none was sent and none opened
        - say of each link when it was sent, its last day and whether its mail went out, the latest
          first
        - say of each page its day, its amount and what became of it, with the payment method where
          one is known
        - of ${sent} links and pages each, a row lists the latest ${listed}
    - the subscribers descriptor
        - sends a link with nothing but the invoice, which it escapes
    - where the sending is offered
        - not while the subscriber has a live tenant
        - not at an invoice that owes nothing still pursued
    - sending a payment link
        - is announced with its last day, closes the dialog and has the record read again
        - sends nothing while no dialog is open
        - confirmed twice before the server answered, sends one link
        - opened and confirmed again after an answer, sends another
        - whose mail did not go out keeps the dialog open, says so, and has the record read again
        - confirmed again after that, no longer says so while it is sent, and closes
        - ${what} is no link left unsent: the dialog stays, and the record is read again
        - answered after another invoice was opened, leaves that one open and unsaid
        - the dialog shows the invoice as the record reads it now, and as it was opened where it
          reads none
        - says why the record could not be read again, and reads it where the operator asks for it
        - closed and opened again, no longer says that a link was not sent
        - opened for another invoice without being closed, does not say that its link was not sent
        - a link not sent is told by its code alone
- `packages/ui-vue/tests/an-operator-writes-off-an-invoice.test.js`
    - writing off an invoice
        - refused ${what}, has the record read again once and is confirmed against what it reads
- `packages/ui-vue/tests/component/an-operator-sends-a-payment-link.test.ts`
    - where the record offers to send a payment link
        - at an invoice that owes, and at no other
        - at none while a tenant of the subscriber lives, or its deletion is not complete
        - at none where the platform does not serve it
    - what the record lists beside an invoice
        - is nothing where no link was sent and no page opened
        - is each link with its day, its last day and whether its mail went out, the latest first
        - says of a page ${what}: ${said}
        - names the last day a page can be paid on, not the day it ends at midnight
        - is only the latest of many, and all of them in a dialog that gives focus back
    - a payment link sent from the subscriber’s record
        - is not sent before the operator read what it asks for, whom it goes to and who can pay
        - of a replacement goes to the address its cancellation gave, and the dialog says so
        - is announced with its last day, listed, and focus is back at its button
        - clicked twice is sent once
        - whose mail did not go out: the dialog says that nothing tries again, and sends a new one
        - refused with ${code} says why in the dialog, and the record is read again
        - refused for a tenant that lives again is offered no more, and focus goes to the section
        - whose mail did not go out, and the record out of reach: the dialog stays with what was
          read last, and follows once it is read
        - shows what the invoice owes once the record is read again behind the dialog
        - is asked for in a dialog named by its heading
- `packages/ui-vue/tests/component/an-operator-writes-off-an-invoice.test.ts`
    - an invoice written off from the subscriber’s record
        - refused ${what}: the record shows the payment, and the dialog offers nothing to confirm
        - refused with ${code} says why and until when, and keeps the dialog and its reason
- `examples/notesapp/tests/integration/a-former-customer-pays-through-a-mailed-link.integration.test.mjs`
    - a former customer of the notes app pays through a mailed link, on PostgreSQL
        - is sent the link, pays on the page it leads to, and reads afterwards that it is paid
        - cannot pay on a page the gateway does not hold

<!-- END proof -->
