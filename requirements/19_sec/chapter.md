---
title: Security and keeping tenants apart
---

The requirements here are stated from the tenant's side, because that is who bears the cost. Some
of them are things SaaSiCat does; several are things the installation has to do around it, and
those are stated as plainly as the rest, because a property that depends on a deployment is not a
property until the deployment provides it.

### SC-SEC-001 — A tenant never sees another tenant's data

🟢 🔒 Under no circumstances, and not because a screen filtered it out.

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/prisma-tenant-subscription-write.test.js`
    - a write never reaches another tenant's row
        - a plan change asked for by a stranger changes nothing
        - a cancellation asked for by a stranger changes nothing
- `packages/nest/tests/a-successor-replaces-the-contract-in-force.test.js`
    - writing a successor
        - refuses a successor for one tenant in place of another tenant's contract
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
- `packages/nest/tests/the-plan-preview-sees-the-bookings.test.js`
    - the add-on route acts only on the bookings of the subscription it serves
        - a cancellation names a booking it does not hold, and nothing changes
        - a reinstatement names a booking it does not hold, and nothing changes
        - its own booking it does reinstate

<!-- END proof -->

### SC-SEC-002 — Which tenant a request belongs to is derived from the authenticated session

🟢 🔒 Never from a value the caller supplied.

_Source:_ `docs/explanation/data-model.md` · internal engineering guidelines

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - the tenant reads whom it is billed to
        - the tenant comes from the session: another tenant's session reads its own subscriber
- `packages/nest/tests/tenant-billing-controller.test.js`
    - the tenant is taken from the session, not from what the caller sent
    - and a session that names none is refused rather than falling back
- `packages/nest/tests/the-plan-preview-sees-the-bookings.test.js`
    - the add-on route acts only on the bookings of the subscription it serves
        - a cancellation names a booking it does not hold, and nothing changes
        - a reinstatement names a booking it does not hold, and nothing changes
        - its own booking it does reinstate

<!-- END proof -->

### SC-SEC-003 — Reads that legitimately cross tenants are named as the exceptions they are

🔵 _(Superseded on 2026-11-03 by `SC-SEC-018`.)_ 🔒 Platform-wide counts an operator needs are the
documented exception; everything else is scoped.
Administration acts on behalf of the platform rather than of a tenant, which is why they are the
only reads that step outside a tenant's boundary.

_Source:_ `docs/explanation/data-model.md`

### SC-SEC-014 — A payment method's reference belongs to exactly one subscriber

🟢 🔒 Within a gateway account, the reference a payment method is kept under names one subscriber,
and it keeps naming it after a newer payment method has replaced it. So asking for a payment method
by its reference is asking whether a named subscriber holds it, and another subscriber is answered
that it holds none rather than with the row; a confirmation carrying a reference another subscriber
holds is refused, rather than recorded or answered as a repeat of a payment method that is not this
subscriber's. Both are reached on the gateway's callback, which arrives without a session, so an
installation that keeps its tenants apart with a policy lifts that policy there (`SC-SEC-022`) and
what the question names is all that is left to bound it. Where a provider issues one reference for
two payers, the second subscriber's confirmation is refused rather than mixed into the first's
(`SC-PRIC-030`): taking it needs an account of its own.

_Source:_ #305

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/a-claim-that-takes-no-row.test.js`
    - a claim that takes no row
        - is refused as a foreign reference, and says nothing of the holder
        - is refused without reading the holder back, because a policy can hide it
- `packages/core/tests/a-reference-belongs-to-one-subscriber.test.js`
    - a reference the account already holds
        - is the subscriber that holds it reading its own back
        - is refused for any other subscriber, naming the reference and its account
        - is refused in a message that does not name the subscriber holding it
        - is refused with the account and the reference beside the sentence
    - the refusal as a caller recognises it
        - is recognised, also from another copy of the class
        - is told apart from every other failure of a write
        - is what an implementation raises where the key refuses the row
- `packages/nest/tests/a-tenant-changes-its-payment-method-through-the-gateway.test.js`
    - changing it opens the gateway form, and the confirmation replaces the one in use
        - a confirmation naming a reference another subscriber holds records nothing, and says so
          once

<!-- END proof -->

### SC-SEC-004 — Every decision that matters is made where the request is served

🟢 🔒 The interface hides what would be refused. It is not what does the refusing.

_Source:_ `docs/guides/build-the-admin-frontend.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-tenant-changes-its-payment-method-through-the-gateway.test.js`
    - the billing permission
        - every route of the payment method is behind authentication and the permission, reading
          included
- `packages/nest/tests/a-tenant-keeps-its-billing-details.test.js`
    - every route of the billing details is behind authentication and the permission, reading
      included
- `packages/nest/tests/a-tenant-reads-its-invoices.test.js`
    - every route of the invoices and confirmations is behind authentication and the permission,
      reading and paying included
- `packages/nest/tests/public-route.test.js`
    - SaaSiCat public route metadata
        - ${controller.name} is recognized by global auth guards
        - unmarked controllers stay protected

<!-- END proof -->

### SC-SEC-005 — Data arriving from outside is validated at the boundary

🟢 🔒 Requests, external systems and files are checked where they enter; code inside the boundary is
trusted.

_Source:_ internal engineering guidelines

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-sign-up-activates-on-a-confirmed-payment-method.test.js`
    - the request for step 4 is validated where it arrives
        - a complete request passes, the tax identifiers left out
        - the offer the sign-up concludes may be named, and an empty name is refused
        - a request without billing details is refused
        - a missing address line and a script URL are each refused, and the form of the country is
          left to the platform
- `packages/nest/tests/bundle-dtos-validate.test.js`
    - CreateBundleDto
        - accepts a complete bundle
        - requires the two identity fields
        - holds the key pattern
        - holds the lengths and the sort-order range
    - UpdateBundleDto
        - accepts an empty patch
        - clears a text field with null, and keeps the same limits
    - CreateBundleVersionDraftDto
        - accepts a complete draft
        - requires the feature list
        - holds the feature-key shape
        - holds the decimal shape, and lets null through
        - holds a plan's own price in pricingOverrides to the same two fraction digits
        - holds the date shape, and lets null through
    - UpdateBundleVersionDraftDto
        - accepts an empty patch and the same shapes as create
        - refuses what create refuses, field for field
- `packages/nest/tests/registration-service.test.js`
    - start() refuses a tenant name with ${what}, keeping and sending nothing
    - start() trims whitespace around the tenant name, a tab and a line feed included
    - start() refuses an unfit tenant name before it renews the code of a registration under way
    - start() takes a tenant name exactly when a subscriber can take it as its legal name
- `packages/spec/tests/schemas.test.js`
    - adminManifestSchema compiles
    - planCatalogSchema compiles
    - promoCodeSchema compiles
    - auditEventSchema compiles
    - planCatalog accepts minimal valid catalog
    - promoCode CreatePromoCodeRequest accepts a typical PERCENT code
    - promoCode CreatePromoCodeRequest rejects lowercase code
    - auditEvent accepts minimal valid entry
    - auditEvent rejects lowercase action
    - adminManifest accepts minimal valid manifest
    - adminManifest rejects the removed planVersions standard page
    - adminManifest accepts the capability ${key}, wherever it is written
    - adminManifest rejects the capability ${key}, wherever it is written
    - adminManifest rejects a capability that is no yes or no
    - every schema file is exported from both entry points
    - and the two entry points offer the same names
    - and the type shells name what the entry points export
    - subscriberLedger accepts a charge carrying its period, origin, source and amount
    - subscriberLedger accepts a discount, which is a negative charge
    - subscriberLedger rejects a charge that states a tax of its own
    - subscriberLedger rejects a charge that names no contract line
    - subscriberLedger rejects a charge without an origin
    - subscriberLedger rejects an origin outside the catalogue of origins
    - subscriberLedger rejects a source outside the kinds of contract line
    - subscriberLedger rejects an empty sourceRef, which would not collide with itself
    - subscriberLedger rejects a charge that names no period
    - subscriberLedger rejects a currency that is not an ISO 4217 code
    - subscriberLedger accepts a correction naming the charge it corrects, the invoice and the
      reason
    - subscriberLedger rejects a correction ${why}
    - subscriberLedger rejects a correction that names nothing it corrects
    - subscriberLedger rejects another charge that names something it corrects
    - subscriberLedger rejects a correction of 0, which moves nothing
    - subscriberLedger accepts a correction that gives back, as a discount's does
    - subscriberLedger accepts a correction of a cent
    - subscriberLedger rejects a charge that leaves out whether it corrects anything
- `packages/ui-vue/tests/component/payload-shapes-that-are-not-the-type.test.ts`
    - DiscoveryPage survives a snapshot that is not a snapshot
        - ${label} renders instead of throwing
        - the null case still shows the documented fallbacks
- `packages/ui-vue/tests/http-adapters.test.js`
    - createFetchHttpClient
        - passes a relative URL through unchanged when there is no base URL
        - prepends the base URL, without doubling the slash
        - leaves an absolute URL alone even with a base URL set
        - reads the headers hook per request, so a refreshed token is picked up
        - awaits an async headers hook
        - asks for JSON
        - an Accept the hook asked for is kept
        - a per-call header wins over the hook, whatever the casing
        - supplies a JSON content type for a body that arrived without one
        - does not invent a content type when there is no body
        - a non-2xx is a response, not a throw
        - response headers are readable under any casing
        - a failed request is marked as one, whichever way the client was built
        - defaultHttpClient is this client with no options
    - createAxiosHttpClient
        - strips the prefix the instance already carries as its baseURL
        - tries several prefixes in order, so the longer one is not shadowed
        - a prefix written with a trailing slash strips the same way
        - a query ends the path, so the prefix is still the prefix
        - a fragment ends it too
        - leaves a URL that does not start with the prefix alone
        - a URL that is exactly the prefix becomes the root, not the empty string
        - without stripPrefix the URL passes through whole
        - no status throws — 304, 402 and 500 all arrive as responses
        - the method is upper-cased and defaults to GET
        - a DELETE carries its body through
        - a response header reads as text, a repeated one joined, anything else as absent
        - json() returns what axios already parsed
        - json() parses a raw string, for an instance with transformResponse disabled
        - every way of turning axios’s own decoding off is read as text
        - responseType json is the one that still means decoded
        - json() does not decode a second time what axios already decoded
        - a decoded string that reads as JSON keeps its meaning
        - json() throws on a raw body that is not JSON, exactly as Response.json() does
        - a body a decoding instance could not parse is the string it kept
        - an empty body throws whatever the instance decodes
        - a declared decoding instance hands an empty data over as the empty string
        - a declared raw instance still throws on an empty data
        - transformResponse null is a pipeline that ran nothing, so the body is raw
        - a config that merely omits transformResponse has not said anything
        - a response carrying no config is read as already decoded
        - text() gives a string either way
        - response headers are readable under any casing
        - a header that is not there reads as null, not undefined
        - survives an instance that reports no headers at all
        - request headers are handed to the instance untouched
    - createAxiosHttpClient — the instance keeps its own error handling
        - a rejection the instance recovers from never reaches the platform
        - a rejection it does not recover from arrives as a response, not a throw
        - a failure with no response stays a throw
        - a structural instance that says nothing is not marked for it
        - …and the way out is the one the fetch adapter uses
        - no validateStatus is imposed on the instance
    - the adapters satisfy what the platform loaders expect
        - a 304 with an ETag is usable by the manifest loader’s cache path
        - a 204 arrives as a status the caller can check before reading a body
    - createAxiosHttpClient — against a real axios instance
        - json() yields what was on the wire, however the instance is configured
        - json() yields what was on the wire when the instance declares how
        - a rejected status is read by the same declaration
        - an instance with its own transform is read as decoding until it says otherwise
        - an empty body throws, whichever instance asked for it
        - an instance that hands the body over reads `""` as the empty string
        - a declaration recovers `""` from an instance that already decoded it
        - `""` is the one body a decoding instance under `auto` cannot get back
        - a body no one could decode is the text it was, where axios kept it
        - a rejected status arrives as a response with its body readable
        - the prefix an instance carries as its baseURL is stripped back off
        - a browser Blob body is read through the text() it exposes
        - what an interceptor rewrites, the adapter can no longer judge
        - a body axios delivered as bytes reads as the value those bytes spell
        - and the two readers of a byte body agree about it
        - an empty byte body throws, as an empty text body does
        - a streamed body is refused by name, not mishandled
        - a transform returning an object still hands that object over
    - createAxiosHttpClient — the transport brand, against real axios
        - a genuine network failure is marked
        - a DNS failure and a timeout are the same fact and are marked too
        - a network failure a rejection interceptor rethrows is still marked
        - an interceptor's replacement error keeps its message
        - …including when it carries axios’s config across, which is the shape that fooled the old
          reading
        - …and when it carries `request` too, which is why `isAxiosError` is read
        - an interceptor rejecting with another request’s failure is that request’s answer
        - a failure while setting the request up keeps its own words
        - a request interceptor that throws is not a transport failure
        - an answered status never reaches the brand at all
        - the reading holds on its own, not only where the adapter calls it

<!-- END proof -->

### SC-SEC-006 — An installation must terminate traffic at a proxy it controls

🟢 🔒 Rate limits identify a caller from a header a client can set. Without a proxy that overwrites
it, an attacker rotates identities and defeats every limit on sign-in, registration, code resends
and promotional codes.

_Source:_ `SECURITY.md`

### SC-SEC-007 — Rate limits are per process and reset on restart

🟢 🔒 An installation running several instances multiplies every limit it configured. They are a
throttle, not a lockout, and an installation that needs the stronger property provides it itself.

_Source:_ `SECURITY.md`

### SC-SEC-008 — The setup token is a bootstrap secret and is removed once bootstrapping is done

🟢 🔒 Anyone holding it before the first administrator exists can take the installation over.

_Source:_ `SECURITY.md`

### SC-SEC-009 — Checks run in a fixed order and fail closed

🟢 🔒 A check that expects an authenticated caller refuses rather than passing when the step before
it did not run.

_Source:_ `SECURITY.md`

### SC-SEC-010 — A vulnerability is reported privately and never described in public

🟢 🔒 Not in an issue, a pull request, a commit message or a release note. A fix may still be
published; its description must not double as instructions.

_Source:_ `SECURITY.md`

### SC-SEC-011 — Security fixes go to the newest release line, and all packages move together

🟢 🔒

_Source:_ `SECURITY.md`

### SC-SEC-012 — A new dependency's licence is part of the decision to add it

🟢 A copyleft dependency would conflict with the terms SaaSiCat is distributed under. A test reads
the licence of every package the published packages bring into an application, and of every file
a package copies out of another, and refuses one it does not know to be permissive; a licence it
cannot read is raised rather than added.

_Source:_ ADR 0001

<!-- BEGIN proof -->

_Tested by:_

- `tests/dependency-licences-leave-the-integrators-code-alone.test.js`
    - how a licence is read
        - a permissive licence, in the spellings packages use, is accepted
        - a copyleft licence is refused, weak or strong
        - a choice is accepted where one alternative is permissive, a combination only where all are
        - a licence that cannot be read is refused rather than assumed
        - the deprecated list form reads as alternatives
    - how a licence file is read
        - a permissive licence is recognised word for word, whatever its title, holders and line
          breaks
        - a permissive licence with anything added to it is not recognised
        - a reworded licence is not recognised until somebody has read it
        - a copyright notice is not read, whatever else it says
        - anything else, a copyleft licence or an empty file, is not recognised
        - the Open Font Licence is not read as MIT, though it opens with the same sentence
        - a file that only mentions a licence is not that licence
    - what the published packages bring into an application
        - the walk reaches the tree
        - every dependency it needs is installed, so its licence can be read
        - every one of them leaves the integrator’s code alone
    - what @saasicat/ui-vue copies out of a development dependency
        - ${copy.what} comes from a package under a permissive licence
        - ${copy.what} is governed only by permissive licence texts
        - a copy whose font is under terms of its own, in a package under MIT › is refused for the
          font’s licence, whatever the file holding it is called
    - a font a package ships from the repository
        - there is one to check
        - ${font} has a licence of its own beside it, and a permissive one

<!-- END proof -->

### SC-SEC-013 — The platform's own routes with lasting consequences check the second factor themselves

🟢 🔒 Suspending or reactivating a tenant (`SC-ADM-005`), publishing a plan or bundle version,
ending a plan version, purging a plan, and importing a catalogue, whose plans are published as they
are created. The check sits on the route rather than in the guards an integrator passes, so a guard
list that leaves it out, an override of that list or a module wired by hand does not switch it off;
a module wired by hand that cannot provide the second factor does not start. It runs after the
caller is established and the role is checked, an operator who has not set up a second factor is
refused, and the shipped administration asks for the code before each of these actions. A route an
application serves itself is the application's to protect.

_Source:_ release 1.0.0-rc.12

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - who deletes a tenant through the administration
        - ${on.name}: ${who} is refused both, with a valid code too, and is not told whether there
          is such a tenant
        - ${on.name}: an operator ${how} looks and does not delete, and is not told whether there is
          such a tenant
        - ${on.name}: the operator with a valid code deletes it
        - everything is read across the tenants, outside the policy that keeps them apart
    - mounted by hand
        - without what deletes a tenant, or without the second factor, it does not start
        - without the platform around it, it still acts across tenants and knows who confirmed
- `packages/nest/tests/lasting-operator-actions-require-the-second-factor.test.js`
    - which routes the platform mounts ask for the second factor
        - the walk reaches every lasting action
        - each one carries the check on its handler, not in the chain an integrator passes
        - no other route asks for it
    - what the chain Nest builds does with a request
        - each chain holds the role check before the second factor
        - the platform administrator without a code is refused by name
        - a wrong code is refused, and the right one passes
        - an operator who has not set up a second factor is refused rather than let through
        - a caller named by `sub` rather than `id` is checked under that name
        - a caller named only by `userId` is refused, since no resolver says to read it
        - a platform administrator the request does not name is refused as unauthenticated
        - a tenant user meets the role check, even holding a valid code
        - every other operator route lets the platform administrator through without a code
    - suspending and reactivating a tenant
        - an override of the administration guards that leaves the check out does not leave it out
    - the catalogue import, a module wired by hand
        - asks for the second factor, whatever guards it was given
        - with no guards, nothing establishes a caller and the import is refused
        - without the second factor available, it does not start
- `packages/ui-vue/tests/component/lasting-actions-ask-for-the-second-factor.test.ts`
    - BundlesPage asks for the code before it publishes
        - nothing is published until the code is entered, and the code goes with it
        - cancelling publishes nothing and answers null, which keeps the publish dialog open
        - a refused code asks again and says why
    - PlansPage asks for the code before it purges, ends or publishes
        - purging sends nothing before the code, then the code
        - a cancelled purge sends nothing and shows no error
        - ending a live version waits for the code, and a cancel answers false
        - publishing from the dialog carries the code
- `packages/ui-vue/tests/lasting-actions-carry-the-second-factor.test.js`
    - a lasting action carries the code in the header, and only when there is one
        - ${c.name} sends it with a code
        - ${c.name} sends no header for an empty code
    - the dialog loop the pages share
        - the action runs with the entered code, and the dialog closes after it
        - cancelling runs nothing and says so
        - a refused code keeps the dialog open, says so, and a second code goes through
        - a package error carrying the status counts as a refusal, not only an AdminError
        - a 401 saying ${code} closes the dialog and reaches the caller: no code helps there
        - a 401 naming the code as wrong or missing asks again
        - any other failure closes the dialog and reaches the caller

<!-- END proof -->

### SC-SEC-015 — An operator's route runs across tenants, and no other route does

🟢 🔒 Every route the platform mounts behind its operator guard chain runs inside the installation's
row-level-security bypass, so an operator's lists and counts are not empty under a tenant's policy.
Every other route — a tenant's, a public one — runs in whatever frame the installation opened for the
request. The frame follows from the guard chain rather than from a list of routes, and the check that
the administrator is calling runs before it opens. This is the exception `SC-SEC-022` names. A chain
an integrator sets for a module the platform mounts frames its routes where it holds `SuperAdminGuard`,
and a route an integrator builds itself chooses its frame with `AdminBypassRlsInterceptor`.

_Source:_ #344

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/an-operator-corrects-a-subscriber-in-the-administration.test.js`
    - every subscriber route
        - ${what}: the subscriber is read outside the tenants' row-level policy
- `packages/nest/tests/an-operator-exports-the-invoice-register.test.js`
    - an export as of a moment
        - is read outside the tenants' row-level policy, every read of it
- `packages/nest/tests/an-operator-finds-a-subscriber.test.js`
    - the list of subscribers
        - is read outside the tenants' row-level policy, the tenants named in one question
    - the head of a subscriber's record
        - is read outside the tenants' row-level policy
- `packages/nest/tests/an-operator-reads-the-invoice-register.test.js`
    - a page of the register
        - is read outside the tenants' row-level policy
- `packages/nest/tests/an-operator-reads-the-open-items.test.js`
    - every read of the open items
        - runs outside the tenants' row-level policy, a page in a few reads
- `packages/nest/tests/an-operator-route-acts-across-tenants.test.js`
    - the frame a route runs in follows its guard chain
        - every route behind the administrator runs in the bypass, and no other does
    - where the handler of a route actually runs
        - an operator's route reads in the bypass
        - a tenant turned away from the operator route never reached a frame

<!-- END proof -->

### SC-SEC-016 — An administrator's second factor is stored sealed, keyed outside the database

🟢 🔒 The TOTP secret of a SuperAdmin is sealed before it is stored and opened after it is read, with
a sealer the installation binds and a key from its configuration: a dump, a backup or a replica of
the database holds nothing that answers the second factor. The platform does not start without a
sealer; plain text is stored only where an installation binds it on purpose. A stored secret the
sealer cannot open — sealed under another key, altered, or stored before sealing — fails the check
rather than passing it, and the administrator enrols again.

_Source:_ #346

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/init.test.js`
    - patching an existing app.module.ts
        - seals the administrator's second factor with a key from the environment
- `packages/nest/tests/a-second-factor-is-stored-sealed.test.js`
    - the AES-256-GCM sealer
        - opens what it sealed, and nothing of the secret shows in the sealed value
        - seals one secret differently every time
        - refuses a value sealed under another key
        - refuses a sealed value that was altered
        - refuses a secret stored before sealing
        - refuses a key of the wrong length when it is made, and says its length
        - refuses text that is not base64 at all
        - refuses 32 bytes written URL-safe or unpadded, and names the form it takes
        - refuses a missing, empty or blank key, and says how to make one
        - takes a key with the line break a file leaves after it
    - the MFA service
        - stores a sealed secret, and the code from the authenticator still checks
        - turns away a code where the stored secret cannot be opened, rather than failing open
        - stores the secret as it is only where plain text is bound on purpose
- `packages/nest/tests/platform-configuration-rules.test.js`
    - a second factor with nothing to seal it
        - is a finding of its own, naming both ways to bind one
        - stops the boot

<!-- END proof -->

### SC-SEC-017 — What a package ships of somebody else's files carries their licence

🟢 Where a package copies files out of another package into what it publishes — `@saasicat/ui-vue`
copies the Material Icons font — the licence and notice files that govern
them are published beside them, as their package states them: those in every directory the copied
files come from and in every one above it up to the package's root, since a directory may carry
terms of its own inside a package under others.

_Source:_ ADR 0001

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/vendor-copies-carry-their-licence.test.js`
    - what this package ships of somebody else's
        - there is something to check
        - ${copy.what} ships with every licence that governs it, as its package states them
        - each copy carries the terms of the package it comes from, not only the nearest
        - dist/assets holds the own stylesheet, the declared copies and references, and nothing else
- `packages/ui-vue/tests/vendor-copies-find-every-licence.test.js`
    - the licences that govern a copy
        - a directory copy carries its own, its package root’s and each copied subdirectory’s
        - a single file carries those from its directory up to the package root, beside it
    - a licence file
        - is found under the names packages give it, and a stylesheet named alike is not
        - lands under a name of its own, and a directory named like one is not taken
    - a notice
        - is told by the file’s own name, whatever the directories on the way are called

<!-- END proof -->

### SC-SEC-018 — Reads that cross tenants are named, and a tenant's reaches only its own subscriber

🔵 _(Superseded on 2026-11-13 by `SC-SEC-019`.)_ 🔒 Everything is scoped to a tenant except the reads
named here. The operator's administration acts on behalf of the platform rather than of a tenant,
the platform-wide counts it needs included. The platform's own work that serves no single tenant
reads across them too: a scheduled run, and a gateway's callback, which arrives without a session
(`SC-SEC-014`). A tenant's own read crosses only to the invoices and contract confirmations of its
subscriber, which reach the tenants joined into it (`SC-ADM-027`), as their invoices keep the tenant
they were issued for. That read is by the subscriber the session's tenant belongs to, never one the
request names; every document it hands out is checked against that subscriber first, and another
subscriber's invoice or contract is answered as one that does not exist.

_Source:_ `docs/explanation/data-model.md` · #336 (decided 2026-11-02)

### SC-SEC-019 — Reads past the tenant policy are named; a tenant's reach only its subscriber and itself

🔵 _(Superseded on 2026-11-14 by `SC-SEC-020`.)_ 🔒 Everything is scoped to a tenant except the reads
named here. The operator's administration acts on behalf of the platform rather than of a tenant,
the platform-wide counts it needs included. The platform's own work that serves no single tenant
reads across them too: a scheduled run, and a gateway's callback, which arrives without a session
(`SC-SEC-014`). A tenant's own read crosses only to the invoices and contract confirmations of its
subscriber, which reach the tenants joined into it (`SC-ADM-027`), as their invoices keep the tenant
they were issued for. That read is by the subscriber the session's tenant belongs to, never one the
request names; every document it hands out is checked against that subscriber first, and another
subscriber's invoice or contract is answered as one that does not exist. Two checks of a tenant's
request read past the policy as well, because they run in guards and interceptors, before the
installation opens the request's frame, and so read the same wherever they are asked: in a guard, in
a handler, in a job and on an operator's route. The check of what a tenant's users may do
(`SC-ADM-055`) reads the tenant's reasons and what they name — an invoice's number, the deletion day
of an ended subscription — and, where a read-only tenant starts a payment, whether one of its
subscriber's invoices is open. The checks of what its plan allows read its subscription — and where
the full entitlement answers, the contract in force and the add-ons beside it — for the features a
route requires and the limit a quota is held to. Both read by the tenant the request is for, as the
session names it (`SC-SEC-002`), never one the request names, and no other tenant's records enter a
tenant's state or limits. What an application supplies to these checks itself — the count behind a
quota, a plan resolved by a resolver of its own — is its own read, in whatever frame the platform
calls it in.

_Source:_ `docs/explanation/data-model.md` · #336 (decided 2026-11-02) · decided 2026-11-13

### SC-SEC-020 — What crosses the tenant policy is named; a tenant's reach only its subscriber and itself

🔵 _(Superseded on 2026-12-22 by `SC-SEC-022`.)_ 🔒 Everything is scoped to a tenant except what is
named here. The operator's administration acts on behalf of the platform rather than of a tenant,
the platform-wide counts it needs included. The platform's own work that serves no single tenant
reads across them too: a scheduled run, and a gateway's callback, which arrives without a session
(`SC-SEC-014`). A tenant's own read crosses only to the invoices and contract confirmations of its
subscriber, which reach the tenants joined into it (`SC-ADM-027`), as their invoices keep the tenant
they were issued for. That read is by the subscriber the session's tenant belongs to, never one the
request names; every document it hands out is checked against that subscriber first, and another
subscriber's invoice or contract is answered as one that does not exist. Two checks of a tenant's
request read past the policy as well, because they run in guards and interceptors, before the
installation opens the request's frame, and so read the same wherever they are asked: in a guard, in
a handler, in a job and on an operator's route. The check of what a tenant's users may do
(`SC-ADM-062`) reads the tenant's reasons and what they name — an invoice's number, the deletion day
of an ended subscription — and, where a read-only tenant starts a payment, whether one of its
subscriber's invoices is open. The checks of what its plan allows read its subscription — and where
the full entitlement answers, the contract in force and the add-ons beside it — for the features a
route requires and the limit a quota is held to. Both read by the tenant the request is for, as the
session names it (`SC-SEC-002`), never one the request names, and no other tenant's records enter a
tenant's state or limits. What an application supplies to these checks itself — the count behind a
quota, a plan resolved by a resolver of its own — is its own read, in whatever frame the platform
calls it in. The record of a download of the tenant's export that the application delivered itself
(`SC-PRIV-020`) reads the tenant's end and writes the download and its audit entry past the policy
as well, because the application reports it once its response has gone out, after its handler has
returned and in whatever frame that leaves; it reads and writes by the tenant the session names,
never one the request names, and the download it writes is that tenant's.

_Source:_ `docs/explanation/data-model.md` · #336 (decided 2026-11-02) · #512 (decided 2026-11-14)

### SC-SEC-022 — What crosses the tenant policy is named; a tenant's reach only its subscriber and itself

🟢 🔒 Everything is scoped to a tenant except what is named here. The
operator's administration acts on behalf of the platform rather than of a tenant, the platform-wide
counts it needs included. The platform's own work that serves no single tenant reads across them
too: a scheduled run, and a gateway's callback, which arrives without a session (`SC-SEC-014`). A
payment link mailed for an invoice its deleted tenant left open (`SC-ADM-069`) is used without a
session as well, and crosses the policy by its token alone: it reads the link, the invoice it was
sent for and the others of that one's chain of corrections, with where they stand, their collections
and their gateway pages, and whether the invoice's subscriber has a live tenant or a deletion under
way; it writes the page it opens and what the gateway says became of a page, a payment made on it
included, with what that payment brings about: the credit of what it pays too much, the taking back
of what was written off of the invoice, and the reasons its subscriber's tenant is held to; and
nothing else a request names is read or written by it. A tenant's own read crosses only to the
invoices and contract confirmations of its subscriber, which reach the tenants joined into it
(`SC-ADM-027`), as their invoices keep the tenant they were issued for. That read is by the
subscriber the session's tenant belongs to, never one the request names; every document it hands out
is checked against that subscriber first, and another subscriber's invoice or contract is answered
as one that does not exist. Two checks of a tenant's request read past the policy as well, because
they run in guards and interceptors, before the installation opens the request's frame, and so read
the same wherever they are asked: in a guard, in a handler, in a job and on an operator's route. The
check of what a tenant's users may do (`SC-ADM-062`) reads the tenant's reasons and what they name —
an invoice's number, the deletion day of an ended subscription — and, where a read-only tenant
starts a payment, whether one of its subscriber's invoices is open. The checks of what its plan
allows read its subscription — and where the full entitlement answers, the contract in force and the
add-ons beside it — for the features a route requires and the limit a quota is held to. Both read by
the tenant the request is for, as the session names it (`SC-SEC-002`), never one the request names,
and no other tenant's records enter a tenant's state or limits. What an application supplies to
these checks itself — the count behind a quota, a plan resolved by a resolver of its own — is its
own read, in whatever frame the platform calls it in. The record of a download of the tenant's
export that the application delivered itself (`SC-PRIV-020`) reads the tenant's end and writes the
download and its audit entry past the policy as well, because the application reports it once its
response has gone out, after its handler has returned and in whatever frame that leaves; it reads
and writes by the tenant the session names, never one the request names, and the download it writes
is that tenant's.

_Source:_ `docs/explanation/data-model.md` · #336 (decided 2026-11-02) · #512 · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/integration/rls-bypass.integration.test.js`
    - under a forced tenant policy a payment link is used by whoever has it
        - leads to the page of a former customer’s invoice, and to none without the bypass
        - sees the live tenant the policy would hide, and leads to no page
- `packages/nest/tests/a-payment-link-is-followed.test.js`
    - a payment link followed under a tenant policy
        - is found and leads to its page, whoever is signed in
        - reads as one nobody was sent without the bypass
- `packages/nest/tests/a-tenant-reads-its-invoices.test.js`
    - a tenant's invoices
        - are its subscriber’s, the newest first, each as the list shows it
        - name one issued in a test operation as one, and one issued live as live
        - include those of an earlier tenant joined into the subscriber, read past the tenant policy
        - come fifty a page, the next after the last of the one before
        - after an invoice the subscriber does not have, are none rather than the first page again
        - of a tenant without a subscriber are none
        - say which document is not archived yet, and list it all the same
    - an invoice's document
        - of the subscriber’s own invoice is the archived file
        - of an earlier tenant joined into the subscriber is the archived file too
        - ${why} is not found, and nothing is read from the archive
    - a tenant's contract confirmations
        - are those of its subscriber that are confirmed, with the installation’s day
        - name one made in a test operation as one, one made live as live, and one not made yet
          neither
        - download as the archived file for the subscriber’s own contract
        - of another subscriber's contract is not found, and nothing is read from the archive
    - the routes
        - serve the tenant of the session, and refuse a request that carries none
        - hand a document out as an attachment under its archived name
        - take an invoice to page after only as an id of bounded length
- `packages/nest/tests/an-invoice-payable-on-a-page-is-not-collected-beside-it.test.js`
    - a page whose time is over and of which nothing was reported
        - is asked about past the policy that keeps tenants apart, whoever asks
- `packages/nest/tests/an-invoice-still-payable-is-not-written-off.test.js`
    - what an installation keeps says how an invoice can still be paid
        - past the policy that keeps tenants apart
- `packages/nest/tests/an-operator-counts-past-the-tenant-policy.test.js`
    - a plan version subscribers are on, behind a tenant policy
        - stays locked against editing
        - is listed with the subscribers the policy hides from the request
    - an add-on version tenants have booked, behind a tenant policy
        - stays locked against editing
    - the operator's figures, behind a tenant policy
        - the plan list counts the tenants on each plan
        - the dashboard reads subscriptions, promo codes and the audit trail
- `packages/nest/tests/an-operator-mails-a-payment-link.test.js`
    - the operator mails a link for an invoice its deleted tenant left open
        - inside the bypass of the tenants’ row-level policy, the message included
- `packages/nest/tests/an-operator-writes-off-an-invoice-over-the-route.test.js`
    - the write-off route
        - writes off and records inside the bypass of the tenants' row-level policy
- `packages/nest/tests/maintenance-is-wired-where-it-is-turned-on.test.js`
    - the platform’s own scheduled jobs
        - the promotional code sweep runs under the RLS bypass, every step of it
- `packages/nest/tests/pending-plan-materialization.test.js`
    - the run reads and writes every tenant's change inside the bypass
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
    - the bypass the access module reaches
        - a module wired by hand reads through the bypass of a module it imports
    - the platform's own tenant routes, as SaaSiCatModule composes them
        - their guard refuses a suspended tenant whose reasons a policy shows only inside the bypass
        - the route that answers the state tells the suspended tenant it is suspended
- `packages/nest/tests/the-application-delivers-the-tenants-export.test.js`
    - the record is read and written past the tenant policy, wherever the application reports it
        - a delivery reported in any frame is recorded for the session’s tenant, and audited
- `packages/nest/tests/what-a-plan-allows-is-read-through-the-bypass.test.js`
    - what a tenant's plan allows is read through the bypass, whatever frame the caller is in
        - StaticFeatureGuard lets a tenant whose plan has the feature through and refuses one whose
          plan has not
        - FeatureGuard, from a cold cache, lets a tenant through whose plan or contract has the
          feature and refuses one without it
        - EnforceQuotaInterceptor refuses a tenant at its limit and lets one under it through
    - the plan reads, as SaaSiCatModule composes them
        - the default stack's plan resolver reads the tenant's plan before the tenant frame
        - the full entitlement reads the tenant's subscription before the tenant frame

<!-- END proof -->

### SC-SEC-021 — A payment link reveals nothing but where it leads

🟢 🔒 A payment link (`SC-ADM-069`) carries a token of 256 random
bits, and the platform keeps only its SHA-256 digest: the token is in no record, notice, audit entry
or log line SaaSiCat writes and is never handed to the gateway, so not even a copy of the database
rebuilds a link. Using it needs no sign-in and always answers with a redirect: to the gateway's page
while the invoice can be paid on it, and otherwise to the installation's return page with `paid`,
`pending`, `not-payable` or `unavailable`. A token nobody was sent, one whose link ran out and one
whose invoice was cancelled, written off or may not be paid by a link any more (`SC-ADM-069`) answer
alike, with `not-payable`, so that answer tells nobody whether a token exists or why it does not
pay. A link pays one invoice, and its page is opened without any customer the subscriber has at the
gateway, so it shows the amount, the invoice number and the issuer, and no address or payment method
kept for the subscriber. Where the application or a proxy in front of it records the paths of
requests, the token is in that record; keeping it out is the installation's.

_Source:_ #339 (decided 2026-11-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-payment-link-is-mailed.test.js`
    - the record of a payment link’s mail
        - reads back without an address that got into it
- `packages/core/tests/a-payment-link-row-becomes-a-record.test.js`
    - a payment link as it is written
        - takes ${what} for no digest, and does not repeat it
- `packages/nest/tests/a-payment-link-is-followed.test.js`
    - a payment link followed is answered in time
        - where the gateway does not answer, and its page is given up
        - where a page another process has opened is answered by nobody
        - where the database does not answer, and the next use asks it again
        - where what it is decided on never settles
    - what is no token anybody was sent
        - ${what}: does not pay, and nothing is read
        - ${what}: does not pay, one row looked for and no turn taken
    - the token of a payment link followed
        - reaches neither the gateway nor what is kept, and what goes wrong is logged without it
- `packages/nest/tests/a-payment-link-is-kept-to-the-message-that-carries-it.test.js`
    - the token of a payment link
        - is in nothing the platform keeps, logs or answers where the mail went out
        - is found by its digest, which is all that is kept of it
        - is nowhere where the mail refuses the message with the link ${how}
        - is nowhere where the mail refuses the message after the operator was answered
        - leaves the reason the mail gave readable, the recipient out of it
        - stands in a text kept whole to its bound, and cut off beyond it
        - leaves no part of itself where the text is cut off within it
        - leaves no part of the recipient where the text is cut off within the address
        - leaves no part of the recipient where a token left out before it draws the cut nearer
        - is out of a text of megabytes, of which no more is read than is kept
        - is not said to be tried again: no run sends it
- `packages/nest/tests/an-operator-mails-a-payment-link.test.js`
    - the operator mails a link for an invoice its deleted tenant left open
        - with a token of 256 random bits below the configured address, kept as its digest alone
- `packages/nest/tests/the-route-a-payment-link-leads-to.test.js`
    - the route a payment link leads to, on ${platform.name}
        - answers ${method} with a redirect to the gateway’s page, kept by no cache and naming no
          referrer
        - answers every link that does not pay alike, to the last header
        - answers what goes wrong with the return page as well
        - takes nothing of the request but the token
        - leads there where the application wraps every answer
    - the route a payment link leads to, in the whole platform on ${platform.name}
        - answers somebody nobody signed in
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a payment link is mailed for an invoice
        - a database without the checks that holds a token is refused, with a sentence that does not
          repeat it
        - a link that keeps ${what} is refused ${ground}
- `examples/notesapp/tests/integration/a-former-customer-pays-through-a-mailed-link.integration.test.mjs`
    - a former customer of the notes app pays through a mailed link, on PostgreSQL
        - is sent the link, pays on the page it leads to, and reads afterwards that it is paid
- `examples/notesapp/tests/the-notes-app-issues-invoices.test.mjs`
    - the notes app's payment link
        - is logged by its number and its last day, and never by its address
        - is written as its message where an outbox is named, and the log does not say more

<!-- END proof -->
