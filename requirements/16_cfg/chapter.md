---
title: Configuring and running an installation
---

Where a setting lives, what happens when it is missing, and what an operator can see about the
configuration that is actually running. The organising idea is that a setting has exactly one
home: a value that can come from two places is a value nobody can be sure of.

### SC-CFG-001 — A setting lives in exactly one place

🟢 Not in a file with a fallback in code, and not in a database with a file that seeds it. Both of
those are a single source of truth with a footnote.

_Source:_ #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-setting-comes-from-the-file.test.js`
    - the value the code runs on is the value in the file
        - the notice period reaches the token from the catalogue
        - the end of a subscription reaches its token from the catalogue
        - the blocked plans reach their token from the catalogue
        - a second catalogue gives a second answer — nothing is baked in

<!-- END proof -->

### SC-CFG-002 — Settings with a money or a legal consequence live in the configuration file

🟢 Where a change goes through review and a deployment. For a value changed twice a year the
deployment is not friction — it is the review, and version control answers "who changed the notice
period, when, and why" better than an audit table does. Delivered for the notice period and the
self-service plan blocks; the settings still passed in code move in later steps.

_Source:_ #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-setting-comes-from-the-file.test.js`
    - the value the code runs on is the value in the file
        - the notice period reaches the token from the catalogue
        - the end of a subscription reaches its token from the catalogue
        - the blocked plans reach their token from the catalogue
        - a second catalogue gives a second answer — nothing is baked in

<!-- END proof -->

### SC-CFG-016 — A setting that moved out of code is removed, not deprecated

🟢 An installation that still passes it in code does not start, and is told which file it belongs in.
Accepting it as a fallback would leave two homes, and ignoring it silently is worse still: the
value an operator set is the one they believe is running, so the application would not fail — it
would work, differently, until a customer's cancellation landed a period late.

_Source:_ #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-setting-comes-from-the-file.test.js`
    - an option that moved refuses the boot
        - ${option} is refused, and the message says where it went
        - both at once are named together, so the fix is one pass
        - an explicitly undefined option is not a passed option
- `packages/nest/tests/the-database-path-reads-its-settings-from-the-file.test.js`
    - a dbCatalog that still carries the values
        - refuses the boot, naming what the option takes now
        - is one finding, not two: the name it also carries is not reported on top
        - and a blank path is the same omission
        - a value left beside the path is refused too, and named
        - a key left beside the path with nothing in it has passed nothing

<!-- END proof -->

### SC-CFG-017 — A required setting is required member by member, not as a block

🟢 A block naming only one of two rhythms is refused rather than read as zero for the other. The rule
that a silent default is an invisible decision does not stop at the outermost level of the
document.

_Source:_ #217

### SC-CFG-018 — An empty list and a zero are values an operator wrote, not omissions

🟢 "No plan is blocked from self-service" and "there is no notice period" are commercial statements,
and the file says them out loud rather than by leaving a line out.

_Source:_ #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-setting-comes-from-the-file.test.js`
    - a catalogue assembled in code without the section
        - names the field and the file rather than throwing a TypeError

<!-- END proof -->

### SC-CFG-019 — A migration tool reports a setting that moved; it does not delete it

🟢 The value is a term somebody agreed. Removing it from the code without writing it into the file
would leave the installation running on whatever the file happens to say — the failure the move
exists to prevent, committed by the tool meant to perform it. What makes reporting safe rather
than lax is [SC-CFG-016](#sc-cfg-016--a-setting-that-moved-out-of-code-is-removed-not-deprecated):
the boot refusal means the report cannot be acted on halfway.

_Source:_ #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/a-db-catalog-block-is-reported.test.js`
    - what the codemod says about a dbCatalog that still carries the values
        - an object literal with no path is reported, with its line and its members
        - a nested object inside the block does not end it early, and its members are not this
          block’s
        - one that names the file, and nothing else, is what the option takes, so it is not reported
        - a path with a value left beside it is an upgrade that stopped halfway, and the value is
          named
        - a spread beside the path is named as one, because what it carries is decided elsewhere
        - a path that is not this block’s own does not count as one
        - a block commented out, or quoted as a sample, is not migration work
        - a live block after a comment that mentions one is still reported, on its own line
        - a value it cannot see into is named for a person to look at
        - a mention that is not a property is not a block
        - a required type member reads as a value passed, and is named for a person
        - a block the file ends inside is still reported rather than lost
        - what counts as migrated is the list the platform refuses by, not a copy of it
        - the sentence says what to write
    - what the report says about one occurrence
        - a block with the values names them
        - a block with a value beside the path names that one
        - a block with nothing left to name says what is missing instead
        - a value it cannot see into says so
- `packages/cli/tests/a-setting-is-reported-not-deleted.test.js`
    - what init says about the settings it wrote
        - every member is reported, flattened to the path it has in the file
        - an empty list reads as one, rather than as nothing at all
        - the report is read off the document, so it follows what the template writes
        - a catalogue the platform would refuse fails here, not at the first boot
    - what the codemod says about a setting still passed in code
        - names both, with the line each is on
        - the set is read off the schema, not written out beside it
        - every setting the schema names has a sentence saying where it goes
        - says where each one goes, separately
        - leaves the source untouched — there is nothing to write back
        - a longer identifier that merely contains the name is not reported
        - reads the value back as well as writing it — the same migration, later
        - a file that passes nothing produces no report at all
        - prose is not scanned — it cannot pass a module option
        - code is
        - a shorthand property is reported
        - a destructured read is reported
        - a mention in a comment is reported, and that is the chosen trade
        - several occurrences of one setting are all named, in file order
- `packages/nest/tests/a-setting-comes-from-the-file.test.js`
    - an option that moved refuses the boot
        - ${option} is refused, and the message says where it went
        - both at once are named together, so the fix is one pass
        - an explicitly undefined option is not a passed option

<!-- END proof -->

### SC-CFG-034 — An installation whose plans live in the database reads its settings from the file

🔵 _(Superseded on 2026-10-04 by `SC-CFG-037`.)_
`dbCatalog` names `config/saas.yaml`, and the platform reads `app`, `currency`, `vatRate`,
`tenantBilling`, `marketing` and `notifications` from it; the plans and the features come from the
database. No option takes a setting as a value in code, so the file defines them by construction
rather than by agreement — an installation still passing the values does not start, and is told
what the option takes instead.

_Source:_ #217

### SC-CFG-035 — Every tax rate is a percentage, wherever it is stated

🟢 💰 19 means 19 %, in `config/saas.yaml`, the catalogue, a checkout offer's price breakdown, a
contract's price snapshot and its lines. Nothing reads a rate in another unit or converts one: a
value outside 0 to 100, or between 0 and 1 — the shape of a fraction such as 0.19 — is refused where
it is read, by the same rule in each place. One unit is the only reading an operator who configured
19 can take for granted.

_Source:_ #282

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plan-catalog-loader.test.js`
    - a VAT rate is a percentage: a fraction is refused, and the bounds are percentages
- `packages/nest/tests/plan-helpers.test.js`
    - getPlanPriceGross refuses a rate that is not a percentage, with the contract code
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a catalogue rate that is not a percentage is refused before the previous contract is closed
- `packages/nest/tests/subscription-contract-service.test.js`
    - SubscriptionContractService
        - a replacement whose rate is refused leaves the previous contract active
        - ${what} is refused when a contract is created directly
    - an offer whose tax rate is not a percentage
        - ${what} is refused and nothing is stored
        - ${what} is a percentage and is recorded as it stands
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a line item learns the money it was booked with
        - a rate ${what} stops the migration and is named
        - a percentage ${what} is recorded as it stands
        - a line that already carries a fraction as its own rate stops the migration too
- `tests/a-tax-rate-is-computed-in-one-place.test.js`
    - arithmetic on a tax rate
        - the scan has sources to read, and the one place is among them
        - happens nowhere else
        - the scan sees the shapes it names, and not prose or other names

<!-- END proof -->

### SC-CFG-038 — The terms are a version and a file, and an archived version stays as it was

🟢 💰 `config/saas.yaml` names the terms by a version and the PDF that holds them. The start archives
each version it has not archived before, byte for byte with its checksum, and does not start where
the file under a version already archived is another one: a changed file is a new version. The
database refuses every update, delete and truncate of an archived version, whoever asks, and the
start refuses an archive whose triggers are missing or disabled, and contracts do not start where
nothing archives the terms the file names. Every contract records the version named when the
subscriber concluded or changed it — a plan change, a booking, a switch they take — and when that
was. A change they schedule records the version named when they schedule it, and the contract
written when it takes effect records that one, unless they agreed to a later version since, which
they agreed to for the whole contract. A successor the operator or the platform writes without them
— a feature withdrawal's reductions, a refresh, a retirement's move at its date — keeps the version
of the contract it replaces, so the terms read back are the ones agreed (`SC-AUD-016`). Invoicing
does not start without terms; where the file names none, nothing is archived and a contract records
no version.

_Source:_ #334 · #276

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/persistence-contract.integration.test.js`
    - the terms archive says whether it keeps the versions it holds
        - built from the reference schema alone, it names both triggers
        - with the migration applied, nothing
        - with the one against a truncate disabled, that one
- `packages/adapter-drizzle/tests/the-terms-archive-asks-one-statement-at-a-time.test.js`
    - a version of the terms is stored
        - by one insert that leaves a version stored before alone, and nothing more where it wrote
        - where it wrote nothing, as the same write for the same checksum
        - and refused for another checksum, naming both
    - a version of the terms is read
        - as it was archived, its bytes its own
        - as nothing where none is archived
    - the archive says what would let a version change
        - from the enabled triggers of its table, asked for by their state
        - from the triggers as node-postgres answers them, a result holding the rows
        - naming the triggers it lacks
        - refusing to read ${what} as no triggers
- `packages/adapter-prisma/tests/integration/persistence-contract.integration.test.js`
    - the terms archive says whether it keeps the versions it holds
        - built from the reference schema alone, it names both triggers
        - with the migration applied, nothing
        - with the one against an update or a delete disabled, that one
- `packages/adapter-prisma/tests/prisma-terms-archive.test.js`
    - the Prisma archive of the terms
        - stores a version conflict-free, and asks for nothing more where it was written
        - a version stored before is the same write for its checksum, and refused for another
        - reads a version back as bytes of its own, and nothing where none is kept
        - says what would let a version change, from the enabled triggers of its table
- `packages/core/tests/a-version-of-the-terms-is-kept-as-it-was-agreed.test.js`
    - an archived version of the terms
        - is read with bytes of its own, not a view into the driver’s buffer
        - with ${what} fails
    - a PDF is recognised by its first bytes
        - ${what}: ${expected ? 'is one' : 'is not'}
    - what a version of the terms may be called
        - is what the schema of config/saas.yaml asks for
        - ${what}: ${expected ? 'may be' : 'may not be'}
    - another file under a version already archived
        - is refused by its code, with both checksums beside it
    - the archive of the terms
        - with both of its triggers enabled keeps what it holds
        - ${what} names what it lacks, and the file that adds it
    - what a scheduled change or a booking recorded as agreed
        - is read back as it was written, its terms none where none were named
        - is nothing where none was recorded, columns absent or null alike
        - ${what} stops the read, naming whose it is
        - is written in the columns of a scheduled change and of a booking, all null for none
- `packages/core/tests/canonical-rows-become-records.test.js`
    - a contract row becomes a contract record
        - the version of its terms reads as it was recorded, none included
- `packages/nest/tests/a-booking-fits-every-plan-ahead.test.js`
    - a booking on a subscription set to move to another plan
        - records what booking it agrees to: the terms named and the notice of the plan’s rhythm
- `packages/nest/tests/a-newer-add-on-version-is-taken.test.js`
    - one that takes something away is scheduled for the end of the booking’s term
        - with what scheduling it agrees to: the terms named and the notice of the plan’s rhythm,
          now
- `packages/nest/tests/a-reduction-is-written-into-the-contract.test.js`
    - the successor the reductions are written into
        - keeps the terms and the notice the subscriber agreed to, whatever the file names since
- `packages/nest/tests/a-subscriber-account-records-its-charges.test.js`
    - an add-on is charged even where writing its contract failed
        - the contract it writes records the latest of what the missed bookings were agreed under
- `packages/nest/tests/a-successor-records-what-the-subscriber-agreed-to.test.js`
    - a change the subscriber makes now
        - records what the file names now, whatever the contract it replaces recorded
    - a successor the operator or the platform writes
        - keeps what the contract it replaces records, the moment it was agreed included
        - in either spelling of the same rhythm
        - is refused in another rhythm, whose days of notice the contract does not hold
        - with no contract to keep from, records what the file names
    - a change the subscriber scheduled, written when it takes effect
        - records what they agreed to then, though the file names newer since
        - and so where the contract in force was agreed at the same moment
        - gives way to newer terms the subscriber agreed to since, with their notice
        - and, where the change moves the rhythm, to the newer terms with the notice of the rhythm
          it was scheduled in
        - with no contract in force, records what they agreed to then
- `packages/nest/tests/a-switch-taken-for-a-term-end-is-made.test.js`
    - the contract a switch taken for the end of the term is made in
        - records what the subscriber agreed to when they took it, and the schedule goes with it
- `packages/nest/tests/a-version-offer-is-taken.test.js`
    - one that takes something away is taken at the end of the term
        - with what taking it agrees to: the terms named and the notice of its rhythm, now
- `packages/nest/tests/an-operator-carries-a-vocabulary-into-running-contracts.test.js`
    - a refresh keeps what the subscriber agreed to
        - ${mode}, with the version of the terms and the days of notice of the contract it replaces
- `packages/nest/tests/pending-plan-materialization.test.js`
    - the contract a scheduled change ends in records what was agreed when it was scheduled, read
      before the write clears it
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - what the subscriber agreed to, on a contract a change writes
        - ${what} ${said}
- `packages/nest/tests/the-server-decides-when-a-change-lands.test.js`
    - a scheduled change records what scheduling it agrees to
        - the version of the terms named, the days of notice of the rhythm it lands in, and when
- `packages/nest/tests/the-terms-are-a-version-and-a-file.test.js`
    - the start archives the version of the terms the file names
        - read beside config/saas.yaml, with its checksum, its name and every byte
        - by an absolute path wherever the settings came from
        - and nothing where the file names no terms
        - a second start with the same file archives nothing again
        - a new version is archived beside the one before, which stays
    - the start refuses terms it cannot keep as they were agreed
        - another file under a version already archived, asking for a new version
        - ${what}, saying what to do, and archives nothing
        - a contract service that would record terms nothing archives does not start
        - refused, the start says so and stops
    - a contract records the version of the terms the subscriber agreed to
        - concluded, the version the file names
        - a change of the subscriber’s records the version named then, and the one it replaces keeps
          its own
        - a successor the operator writes keeps the version and the days of notice of the contract
          it replaces
        - and refuses to keep the days of one rhythm in a contract of another, writing nothing
        - none where the file names no terms
    - invoices
        - do not start without terms, which every contract they invoice records
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - an archived version of the terms is kept as it was agreed
        - refuses ${what}, and the version stays
        - still refuses after the migration ran a second time
        - a database from before gains what the fragments declare, and a contract agreed when it was
          written
        - a role row-level security hides contracts from stops it, naming the table and the role
        - once it has run through, a run as a role under row-level security asks nothing of the rows

<!-- END proof -->

### SC-CFG-003 — A setting that must change without a deployment is kept out of the file entirely

🟢 And lives in one audited place instead of two. Adding a second home is what this rule exists to
prevent.

_Source:_ #217

### SC-CFG-004 — Payment credentials are never in a committed file and never in a table

🟢 They come from the environment.

_Source:_ #217

### SC-CFG-005 — A missing required setting stops the installation, naming the file and the field

🟢 A silent default is also a decision, just an invisible one.

_Source:_ #217 · `docs/reference/options.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/enforcement-chain-check.test.js`
    - the message names the true cause
        - the option, when the option is what unbound the guard
        - and the entitlement path, when the app never set it
        - both name the way out of what the check cannot see
- `packages/nest/tests/platform-configuration-rules.test.js`
    - the rule table
        - a sound configuration violates nothing
        - every rule has a distinct id, a message and a docs link
        - a rule that does not apply stays silent
    - the typed errors that predate the table
        - a lone capability failure still raises PersistenceCapabilityError
        - the same failure alongside another is reported as one of two
    - every rule can actually fail
        - every rule fails in at least one probe
        - ${rule.id} renders a message a reader can act on
        - the capability rule names both capabilities it is missing
        - the capability rule names the add-on booking where add-ons are booked, and only there
- `packages/nest/tests/preflight.test.js`
    - formatPreflightReport
        - OK report contains OK checkmark
        - error report lists findings with codes

<!-- END proof -->

### SC-CFG-039 — A start is refused while a payment method it takes has no reversal period

🟢 `config/saas.yaml#payments.reversalDays` names in whole days, for a card and for a direct debit,
how long a payment can still be reversed, without a default: the period is the installation's
agreement with its bank and its gateway, and a guessed one would forget a subscriber's contact data
while a payment can still come back (`SC-PRIV-032`). A start where a payment method an account
offers, or one an open collection still uses, has none is refused with a sentence naming the key.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-payment-is-reversible-to-the-end-of-its-last-day.test.js`
    - the days a payment by one payment method can be reversed
        - are those the installation names for its payment method
        - are the longest it names where its payment method has none, never fewer
        - are the longest of several it names, for a catalogue handed over in code that names more
        - are the longest it names for a payment by a method SaaSiCat does not know
        - are the longest known where the installation names none at all
- `packages/nest/tests/a-payment-keeps-the-end-of-its-reversal-period.test.js`
    - a start
        - is refused while an attempt that is open collects by a method without a period, naming the
          key
        - is refused for an attempt that is planned and not sent yet as well
        - names an account the file no longer names and the missing period in one message
        - goes ahead where that method has its period
        - goes ahead once the attempt is settled, though the method has no period
- `packages/nest/tests/a-start-names-the-reversal-period-it-lacks.test.js`
    - the file
        - is refused without a reversal period, naming the key
        - is refused for ${what}
        - takes ${what}
    - the start
        - is refused while a method offered for new payment methods has no period, naming it
        - names every offered method without a period at once
        - is refused for a catalogue handed over in code with no periods at all
        - is refused while a direct debit is in use at an account that offers none, naming it
        - goes ahead once that direct debit was replaced by a card
        - goes ahead with a period of one day for every method it takes
        - goes ahead with no period where it takes no payment method and none is in use

<!-- END proof -->

### SC-CFG-006 — A misconfigured installation is told everything that is wrong at once

🟢 Each problem named and linked to what it means. Fixing them is one restart, not one per line.

_Source:_ `docs/reference/options.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/default-doctor-checks.test.js`
    - PlanCatalogDoctorCheck
        - error when no plans
        - error when the catalogue cannot be read
        - ok with plans + details contain planIds
        - names no feature count where the catalogue lists no features, since discovery supplies
          them
    - DiscoverySnapshotDoctorCheck
        - warning when snapshot empty
        - ok with content
    - UserPortDoctorCheck
        - ok when findByEmail does not throw
        - error when findByEmail throws
    - AdminManifestDoctorCheck
        - ok with standardPages count
        - error when getManifest throws
    - IssuerIdentityDoctorCheck
        - a refusal is reported as the error it would be at the next start
        - an installation that records nothing is warned that nothing is compared
        - an unchanged identity says what changing it would cost
        - a declared correction is reported before the start applies it
        - the first naming, and an installation that names none
    - InstallationMarkDoctorCheck
        - is silent where the database is this environment’s
        - warns, before the first mark, that nothing is deleted until the operator marks it
        - is an error where the database is another installation’s, naming both
        - is an error where the mark cannot be read, and fine where nothing is deleted at all
    - InstallationMarkDoctorCheck on how the installation operates
        - names a test operation, and is not alarmed by it
        - is an error where the documents recorded another operation, naming the mark that repairs
          it
        - is an error where the documents recorded both, which no mark repairs
        - is silent about documents that recorded the operation the mark says
    - PLATFORM_DOCTOR_CHECK_PROVIDERS
        - holds every platform check, and nothing else
- `packages/cli/tests/doctor-flow.test.js`
    - DoctorFlow.run
        - all checks ok → overall=ok, exitCode=0
        - one warning + ok → overall=warning, exitCode=0
        - one error → overall=error, exitCode=4
        - exception in check → severity=error with exception message
        - empty check list → overall=ok
    - DoctorFlow.formatReport
        - shows icons per severity
- `packages/nest/tests/enforcement-chain-check.test.js`
    - the message names the true cause
        - the option, when the option is what unbound the guard
        - and the entitlement path, when the app never set it
        - both name the way out of what the check cannot see
- `packages/nest/tests/platform-configuration-rules.test.js`
    - the rule table
        - a sound configuration violates nothing
        - every rule has a distinct id, a message and a docs link
        - a rule that does not apply stays silent
    - all of them at once
        - independent mistakes are reported together
        - the error names every one of them, numbered, each with its link
        - one problem is still phrased as one
        - a message names which of a set is missing, not that some are
    - a dbCatalog whose file did not load
        - is a finding of its own, naming the option, the path and where it was resolved
        - is reported beside whatever else is wrong, not instead of it
        - says nothing where the file loaded, and nothing on the quickstart path
- `packages/nest/tests/preflight.test.js`
    - runPreflight
        - empty catalog → overall=ok, total=0
        - everything present → overall=ok
        - plan with unknown feature → overall=error, kind=plan
        - bundle with unknown feature → kind=bundle, BUNDLE_FEATURE_UNKNOWN
        - findings are deterministically sorted (kind, entityKey, version, code)
- `packages/nest/tests/the-database-path-reads-its-settings-from-the-file.test.js`
    - a file that does not load
        - stops the boot with the loader's error, naming the path
        - and names the option that named it, which the loader cannot
        - is one finding beside the others, not a throw ahead of them
        - or the field it is missing, rather than a TypeError further down

<!-- END proof -->

### SC-CFG-007 — A capability that is turned off says so, once, at start-up

🟢 A capability that vanishes without a word is indistinguishable from a bug in the integrator's own
code.

_Source:_ ADR 0007

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/enforcement-chain-warnings.test.js`
    - SaaSiCatModule.forRoot — enforcement-chain warnings
        - warns when no plan resolver and no fallback plan are configured
        - stays silent once defaultPlanId activates the static entitlement stack
        - registers the coverage check instead of warning on the option alone
        - stays silent on the default path with the guard bound
        - the inert branch registers the check too, with the state that says so

<!-- END proof -->

### SC-CFG-020 — A value in the configuration file may name an environment variable

🟢 Written as `${NAME}`, and resolved when the file is read — before the schema checks it, so a
variable standing in for a number is held to the same rule as a number typed into the file. The
resolved text is read as the type the field declares: `NOTICE_DAYS=14` is the integer 14, and a
build number stays a string where the field is one. It is what lets one file serve local development
and production, wired differently by the deployment rather than by a second file. A reference
inside a YAML flow collection has to be quoted; that is the parser's rule, not this one's.

_Source:_ #260

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-value-in-the-file-may-name-a-variable.test.js`
    - a reference is resolved before the schema looks, as the type the field declares
        - an integer field reads the variable as an integer
        - a number, a boolean and a string field each read it as their own type
        - a reference may sit inside a string and inside a list
        - a dollar sign that opens no well-formed reference is ordinary text
        - the schema still decides after the value is resolved
        - a document without a reference is untouched
    - the file the platform reads at boot
        - resolves against the process environment unless told otherwise

<!-- END proof -->

### SC-CFG-021 — A variable the file names and nothing sets stops the installation, naming both

🟢 The variable and the field, in one sentence, with the way out beside them — the default syntax
`${NAME:-value}`, which is the one exception: a reference that declares a default is satisfied by
it when the variable is unset or empty. Every missing variable is named at once rather than one
per restart.

_Source:_ #260

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-value-in-the-file-may-name-a-variable.test.js`
    - a variable nobody set
        - is refused with the variable and the field
        - every missing variable is named at once, not one per restart
        - a default declared in the file stands in for it
        - a set variable wins over the default
        - a variable set to nothing takes the default too
        - without a default, an empty variable is a value, and the schema judges it
        - a name the environment only inherits is not set

<!-- END proof -->

### SC-CFG-022 — A variable whose value does not fit the field is refused, not read as zero

🟢 💰 `monthly: ${NOTICE_DAYS}` with `NOTICE_DAYS=abc` does not become `NaN` and does not fall back
to `0`: it stops the installation, naming the variable, the text it resolved to, and the type the
field takes. That is the silent zero the move into the file exists to end, one level down. The
reading is strict — `1.5`, `1e3` and a leading space are not integers — because the text is what
somebody typed into a deployment, and a lenient reading is how a typo becomes a term.

_Source:_ #260

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-value-in-the-file-may-name-a-variable.test.js`
    - a value that does not fit the field
        - ${why} is refused for an integer field, and neither NaN nor zero gets through
        - a whole negative number is an integer — the schema then applies its minimum
        - digits enough to overflow are refused, not read as infinity
        - a number field refuses a comma decimal
        - a boolean field accepts only true and false
        - a variable cannot stand in for a whole list
        - a string carrying several references names all of them, not the first

<!-- END proof -->

### SC-CFG-023 — A variable whose name says it holds a credential may not be referenced from the file

🟢 🔒 A value the file resolves becomes part of the catalogue: shown on the login page, quoted in
validation errors, recorded as the applied configuration. A secret must not take that route, so a
reference to a variable named as one — `SECRET`, `TOKEN`, `PASSWORD`, a `PRIVATE_KEY` or an
`API_KEY` — is refused whether or not it is set, and the refusal does not quote the value.
Credentials stay in the environment and are read where they are used, which is what the
`…EnvVar` options carry: the name of a variable, not its value. Where the absolute stops: the
recognition is by name, since a value cannot be inspected for secrecy, so a credential under an
innocuous name passes this guard, and a key is refused only when a qualifier says what kind it is.

_Source:_ #260 · #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-value-in-the-file-may-name-a-variable.test.js`
    - a credential named in the file
        - \${${name}} is refused whether or not it is set
        - \${${name}} is an ordinary variable

<!-- END proof -->

### SC-CFG-024 — The environment is resolved only for the installation's own configuration file

🟢 🔒 A document that arrives another way — the catalogue import takes one over HTTP — has every
reference refused, with a sentence saying why. Resolving `${DATABASE_URL}` for whoever can post a
YAML body would hand them the server's environment one variable at a time.

_Source:_ #260

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-value-in-the-file-may-name-a-variable.test.js`
    - a document that did not come from the file
        - has every reference refused when no environment is given
        - the catalogue import gives none, so an upload cannot read the server environment

<!-- END proof -->

### SC-CFG-025 — The installation records the configuration it applied, and notices when it changed

🟢 At every start the platform fingerprints the settings it is running on — the resolved values, not
the file's text, so a variable that moved in production is a change — and compares them with the
record of the last start. No record: written. Same fingerprint: nothing happens, which is what almost
every start is. Different: the record is replaced, and what changed is written down beside it, with
both values of every leaf that moved. The fingerprint covers the settings and not the catalogue: a
plan added to the file is not a configuration change. An installation whose data access keeps no
record runs the configuration all the same, and says so once, at start.

_Source:_ #260 · #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/settings-subtree.test.js`
    - the settings subtree
        - is the catalogue without its plans, features and format marker
        - a block left out of the file is left out of the subtree, not written as undefined
        - every excluded name is a property the schema declares
        - a block the schema gains is a setting until somebody says otherwise
    - the difference between two settings subtrees
        - is empty for the same values in another order
        - names each changed leaf by its dotted path, with both sides
        - a list that changed is one difference, not one per element
        - a leaf that appeared or vanished is reported with undefined on the missing side
- `packages/nest/tests/a-boot-records-what-it-applied.test.js`
    - the three states a boot can find the record in
        - no record: the first boot writes one, and the log says so
        - same fingerprint: the record is left alone, and nothing is said
        - same fingerprint, moved file: the source follows, the moment does not
        - different fingerprint: the record is replaced and the difference written down
        - a change that cannot be written leaves the record alone, so the next start notices again
        - a plan added to the catalogue is not a settings change
    - an installation whose adapter keeps no record
        - boots, says so once, and answers the endpoint without a record
        - a failing port does not take the boot down, and the log names the file
- `packages/nest/tests/an-operator-corrects-its-own-details.test.js`
    - a start that finds the issuer where it left it
        - carries a declared correction through, and keeps the declaration
- `packages/nest/tests/the-settings-subtree-reaches-both-catalogue-paths.test.js`
    - the database path carries every setting the schema declares
        - the scan sees the settings, so an empty list is not a broken scan
        - a value handed in for each of them comes out in the subtree

<!-- END proof -->

### SC-CFG-026 — The record of the applied configuration is a mirror, never a source

🔵 _(Superseded on 2026-09-16 by `SC-CFG-036`.)_ 💰 Nothing reads it to decide behaviour. A record
that disagrees with the file changes nothing about what runs — the file is the one place a setting
lives — and the disagreement is what the next start records as a change. Held two ways: a start
against a record that says otherwise runs on the file's values, and no code outside the record's own
module and its wiring reaches for the port.

_Source:_ #260 · #217

### SC-CFG-036 — The record of the applied configuration is a mirror, never a source of settings

🟢 💰 No setting is ever read out of it: a record that disagrees with the file leaves every value the
file names in force — the file is the one place a setting lives — and the disagreement is what the
next start records as a change. It is read for one thing that is not a setting, the legal entity this
installation last ran as, and there it decides only whether the start continues at all
(`SC-PRIC-092`); no value from it reaches anything that runs. Held three ways: a start against a
record that says otherwise runs on the file's values, no code outside the record's own module, its
wiring and that one check reaches for the port, and a record disagreeing about every other value
still starts.

_Source:_ #260 · #217 · #293

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-boot-records-what-it-applied.test.js`
    - the record is a mirror, never a source
        - a record that disagrees with the file changes nothing about what runs
- `packages/nest/tests/an-operator-corrects-its-own-details.test.js`
    - the record is still a mirror
        - a record disagreeing about every other value changes nothing about what runs
- `packages/nest/tests/the-record-is-a-mirror.test.js`
    - the applied-settings port
        - the scan sees the wiring, so an empty result is not a broken scan
        - is reached from the record and its wiring, and from nowhere else
        - every wiring exemption is still there to be exempted
        - the record itself never reads a setting out of what it stored

<!-- END proof -->

### SC-CFG-027 — The record says where the values came from

🟢 The absolute path of the file the platform read, or a sentence saying the values were handed to it
in code, where no path exists to name: an object passed as `planCatalog`. The platform does not
invent a path it did not read.

_Source:_ #260

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-boot-records-what-it-applied.test.js`
    - where the record says the values came from
        - the absolute path of the file the platform read
        - a catalogue built in code says so rather than inventing a path
- `packages/nest/tests/the-database-path-reads-its-settings-from-the-file.test.js`
    - where the record says the values came from, on the database path
        - the absolute path of the file dbCatalog names

<!-- END proof -->

### SC-CFG-028 — There is one record per installation

🟢 The row's identity is the installation's, because one installation serves one application and owns
its database. A second row cannot be written — the database refuses it, not the code — and a start
replaces the one row rather than adding to it. A notice period negotiated per tenant would be a
different table, not a second row here.

_Source:_ #260

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/prisma-applied-settings.repository.test.js`
    - the one row
        - the first record is an insert keyed on the installation id that skips a duplicate
        - a replacement is one update keyed on the id and the fingerprint that was read
        - a guard the row no longer matches answers false, and the row stands
        - reads back what was written, and null before anything was
        - a JSON column that is not an object reads as no settings, not as a crash
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - the applied settings hold one row, and the database is what holds them to it
        - a second id is refused by the constraint, on the reference schema
        - and on a database that gained the tables from the migration alone

<!-- END proof -->

### SC-CFG-008 — An operator can see when the running configuration was applied, and from where

🟢 Somebody who edited the file an hour ago otherwise has no way to
tell whether it has landed. The timestamp is the requirement, not decoration.

_Source:_ #217 · #260

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-settings-endpoint.test.js`
    - what the endpoint says about the running configuration
        - the values, fingerprint and source come off the catalogue, the moment off the record
        - a record that describes another configuration gives no moment, and says so by null
        - without a port the running values are still answered, and nothing is claimed about a
          record
        - a change arrives with what moved, both values, and its acknowledgement
- `packages/ui-vue/tests/component/settings-page-shows-when-it-was-applied.test.ts`
    - SettingsPage
        - says when the running configuration was applied, and from where
        - a change is shown with what moved, and can be marked as seen
        - an installation that keeps no record is told so, and still sees its running values
        - a record that describes an earlier configuration is named as stale
        - a failed acknowledgement is reported through the notify port, and the change stays open
- `packages/ui-vue/tests/settings-resource.test.js`
    - settingsResource
        - read asks for the settings
        - acknowledgeChange posts to the change, with its id escaped
        - a read that answers nothing is an error, not a page with no facts
        - every operation this descriptor declares has a case above
- `packages/ui-vue/tests/settings-view.test.js`
    - flattenSettings
        - one row per leaf, at the path the file spells, in the order it wrote them
        - a list is one leaf — one setting the operator wrote, not a row per plan
        - an empty block is a leaf reading {}, so present-but-empty stays apart from absent
        - nothing in, nothing out
    - showSettingValue
        - a string reads as itself, everything else as JSON, so 0, "0" and [] stay apart
        - a leaf that did not exist on one side reads as the word for absent
- `packages/ui-vue/tests/use-applied-settings.test.js`
    - loading the view
        - loads on creation, and a reload after a failure clears the error
        - loading is on while the read is in flight, and off after
        - a refresh that fails takes the old facts off the screen with it
        - of two overlapping reloads, the newer answer stands even when it arrives first

<!-- END proof -->

### SC-CFG-009 — A configuration change is noticed and reported

🟢 The record inside the application is unconditional; notifying people by mail is an addition,
never a substitute. An address list that silently swallowed the notification because nobody wired
mail would be worse than having neither.

_Source:_ #217 · #260

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-changed-configuration-is-reported.test.js`
    - addresses in the file and an email port bound
        - every address is mailed what moved, and the change is recorded regardless
        - confirming the terms an orderly retirement rests on is reported like any change
        - a boot that finds nothing changed mails nobody
        - an address taken off the list is told that once, and nothing after
        - emptying the list is the last thing the old list hears about
        - the first boot has nothing to compare against, so it mails nobody
        - a mail that fails is logged, the others still go out, and the boot completes
        - a send that never answers does not hold the boot
        - the boot log says once that changes are mailed
    - addresses in the file and no email port
        - the change is recorded, nobody is mailed, and the boot log says so once

<!-- END proof -->

### SC-CFG-029 — Who is told about a change lives in the configuration file

🟢 The addresses stand in `config/saas.yaml` beside the settings they are about, because the people
who want to know are not necessarily the ones who sign in, and the person who deploys is often not
the person who cares that the notice period moved. Each address is mailed what moved — every leaf,
with both values — the file it came from, and when the start noticed it. A mail that cannot be sent
is logged and does not stop the others, and the record is written before any mail goes out.

_Source:_ #260 · #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-changed-configuration-is-reported.test.js`
    - addresses in the file and an email port bound
        - every address is mailed what moved, and the change is recorded regardless
        - confirming the terms an orderly retirement rests on is reported like any change
        - a boot that finds nothing changed mails nobody
        - an address taken off the list is told that once, and nothing after
        - emptying the list is the last thing the old list hears about
        - the first boot has nothing to compare against, so it mails nobody
        - a mail that fails is logged, the others still go out, and the boot completes
        - a send that never answers does not hold the boot
        - the boot log says once that changes are mailed

<!-- END proof -->

### SC-CFG-030 — Mail reaches nobody silently

🟢 Where the file names addresses and no email port is bound, the change is recorded in the
application and the start says so once — the addresses reach nobody, and the log is what says it.
Where the file names nobody, in-app only is what the installation asked for, and nothing is said:
an installation of one operator who signs in daily needs nothing else, and a warning at a correct
configuration teaches people to skip warnings.

_Source:_ #260 · #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-changed-configuration-is-reported.test.js`
    - addresses in the file and no email port
        - the change is recorded, nobody is mailed, and the boot log says so once
    - nobody named in the file
        - is in-app only by choice: recorded, nothing mailed, nothing said about mail

<!-- END proof -->

### SC-CFG-031 — A recorded change survives until an operator acknowledges it

🟢 The acknowledgement records who and when, keeps its first author when repeated, and is written to
the audit trail as the operator's action. It is the only thing anybody can do to the record, and it
changes no setting.

_Source:_ #260 · #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/the-settings-endpoint.test.js`
    - acknowledging a change
        - records who and when, is audited as the operator's action, and answers the record
        - without the audit logger, the author is derived the same way — and nothing is audited
        - a second acknowledgement keeps the first author and answers the record as it stands
        - an id nothing recorded is refused by name
        - an installation that keeps no record has nothing to acknowledge
- `packages/ui-vue/tests/component/settings-page-shows-when-it-was-applied.test.ts`
    - SettingsPage
        - says when the running configuration was applied, and from where
        - a change is shown with what moved, and can be marked as seen
        - an installation that keeps no record is told so, and still sees its running values
        - a record that describes an earlier configuration is named as stale
        - a failed acknowledgement is reported through the notify port, and the change stays open
- `packages/ui-vue/tests/use-applied-settings.test.js`
    - acknowledging a change
        - replaces the change in place with what the server answered
        - each button reports its own request: the first to answer clears only itself
        - a failure is reported through the notify port, and the change stays as it was

<!-- END proof -->

### SC-CFG-032 — One edit is recorded once, however many replicas start on it

🟢 Several replicas of one installation start together after one edit of the file, and each finds
the same difference between the record and what it runs. The record is replaced by whichever start
gets there first — every write to it is guarded on the fingerprint that start read — and that start
alone writes the change and mails the addresses; the others find the record already saying what they
run, and say nothing. A replica running a different file than the one that won has a difference of
its own, and records it: two files in flight are two changes, and both are true.

_Source:_ #266

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/one-edit-is-recorded-once.test.js`
    - replicas of one file starting together after one edit
        - three replicas, two addresses: one change, and one mail per address
        - the start that recorded it says so; the others find it recorded and say nothing
        - a first start in several replicas writes one record, and one of them says so
        - a file moved on every replica is one relocation, not a race anybody loses
    - replicas running different files
        - each records the difference it found, and the record ends on one of them
        - an old start between two new ones is three real moves, dated in the order they landed

<!-- END proof -->

### SC-CFG-033 — The changes are listed in the order the record went through them

🟢 Not by the moment each start read from its own clock, which is what a change's `noticedAt` is: a
start delayed between reading its clock and writing can land after another start's move and still
carry the earlier moment. The database numbers each change at the write that records it, and the
list follows that number — the same answer every time it is asked, and a row recorded before the
number existed keeps the place it was listed in until then.

_Source:_ #266

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/prisma-applied-settings.repository.test.js`
    - the changes
        - a listing is by the recorded order and passes the acknowledgement filter and the limit
          through
- `packages/nest/tests/one-edit-is-recorded-once.test.js`
    - replicas running different files
        - an old start between two new ones is three real moves, dated in the order they landed
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a correction in the journal names what it corrects
        - gives the journal the three parts, and the database holds a correction to them
        - adds the check the reference schema holds, clause for clause
        - a check of its name that asks for something else is replaced, and a discount’s correction
          goes in
        - a second run leaves the journal as the first one did
        - a correction already there without what it corrects stops it, and says so
        - a correction written after db push that ${what} stops it, and says so

<!-- END proof -->

### SC-CFG-010 — An installation that declares a protection and enforces nothing does not start

🟢 Where routes are annotated as requiring a feature and nothing is checking it, the installation
refuses to boot and names the routes. Otherwise the routes answer, the limits read as unlimited,
and the first signal is a customer using something they never bought. A protection the integrator
wrote themselves counts, once they say it is one — recognition is by declaration, not by the class
being named the same as ours.

_Source:_ `docs/guides/upgrade-to-1.0.md` · release 0.27.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/enforcement-chain-check.test.js`
    - nothing can resolve a plan — the annotations are inert
        - refuses to boot when a route requires a feature
        - refuses to boot for a quota annotation too
        - a guard in front of the route does not make it enforceable
        - boots when no route is annotated at all
    - the platform bound its own guard
        - says nothing, whatever the routes look like
    - quotas are a second runtime, and the V3 path does not carry it
        - a quota route on the V3 path refuses the boot
        - the message names every way out, including the opt-out
        - a guarded quota route on the V3 path is refused too
        - a feature-only route on the V3 path still boots when it is guarded
        - and the static path with a plan resolver boots with quota routes
        - the inert case still speaks first, so its message is the one read
- `packages/nest/tests/enforcement-chain-refuses-boot.test.js`
    - an application whose enforcement chain is broken does not start
        - inert entitlement plus an annotated route: boot fails
        - globalFeatureGuard: false plus an unguarded annotated route: boot fails
    - an application whose chain is intact starts
        - globalFeatureGuard: false with the guard bound per route
        - the platform binding its own global guard
        - inert entitlement with nothing annotated — a catalogue-only app
        - the V3 entitlement path, with FeatureGuard bound per route
        - …but the same path with no feature guard at all does not
        - …and neither does the V3 path with a quota nothing counts
        - a quota route boots once something can resolve a plan
        - enforcementChainCheck: false is a way out that works
        - …and it turns off only that check
- `packages/nest/tests/platform-configuration-rules.test.js`
    - forRoot runs the table
        - the same configuration fails through the module
        - tenantManifest without plan resolution fails before anything is assembled

<!-- END proof -->

### SC-CFG-011 — An application that declares nothing to enforce still starts

🟢 A catalogue with no runtime enforcement is a real shape, not a mistake.

_Source:_ release 0.27.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/enforcement-chain-check.test.js`
    - globalFeatureGuard: false — the app binds its own
        - boots when every annotated route has a feature guard
        - refuses to boot and names the route when one is unguarded
        - is not fooled by a guard that merely shares the name
        - ignores helper methods that inherit a class-level requirement
        - reports an unrecognised wrapper rather than assuming it is safe
        - a quota-only route is not a guard question
- `packages/nest/tests/enforcement-chain-warnings.test.js`
    - SaaSiCatModule.forRoot — enforcement-chain warnings
        - warns when no plan resolver and no fallback plan are configured
        - stays silent once defaultPlanId activates the static entitlement stack
        - registers the coverage check instead of warning on the option alone
        - stays silent on the default path with the guard bound
        - the inert branch registers the check too, with the state that says so
- `packages/nest/tests/saasicat-module-escape-hatches.test.js`
    - globalFeatureGuard
        - defaults to binding StaticFeatureGuard as APP_GUARD
        - false removes the global APP_GUARD binding
        - false keeps the guard class available as a provider to bind manually
        - false does not disable the quota interceptor
- `packages/nest/tests/saasicat-module.test.js`
    - StaticEntitlementService (via StaticPlanResolver)
        - snapshot returns features+quotas from the plan catalog
        - hasFeature + quotaLimit as convenience methods
        - snapshot with an unresolved plan = empty set

<!-- END proof -->

### SC-CFG-012 — Conflicting routes stop the boot

🟢 Rather than one quietly shadowing the other and an operator discovering it from a support ticket.

_Source:_ `docs/guides/integrate-into-an-existing-app.md`

### SC-CFG-013 — A generated application does not compile until the integrator names their access rules

🟢 An empty list is this platform's word for "deliberately open", so scaffolding one would have left
the discovery and manifest endpoints answering to anybody.

_Source:_ release 0.27.0

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/init.test.js`
    - what gets written
        - the minimum is seven files, one of them a quota provider
        - each quota adds one provider, named after its key
        - --skip-hasher drops the hasher and keeps the persistence bundle
        - with a hasher the bundle wires it
        - no file goes out with an unsubstituted token
        - every template is reachable through some plan
    - the names it derives
        - a multi-word key still produces valid identifiers
        - the quota model becomes the Prisma delegate, not the model name
        - a quota without a model counts a delegate named after the key
        - the case helpers round-trip the shapes the plan relies on
    - the YAML it writes
        - quotas land under both plans, at different limits
        - there is no such thing as a plan without quotas
        - nothing has a trailing space
    - patching an existing app.module.ts
        - the admin module is registered, not merely imported
        - nothing is imported that the inserted code does not use
        - every symbol the block uses is imported
        - seals the administrator's second factor with a key from the environment
        - what was already in the array keeps its own line
        - the imports go after the last existing one
        - running it twice does nothing the second time
        - a file it cannot edit is declined, with the block to paste
        - a one-line decorator is declined, and the reason names the shape it wants
        - the limit filter is printed, not inserted
        - without persistence it comments the line instead of importing nothing
    - what the plan implies for the patch
        - a generated persistence bundle is an imported one
        - the admin module import path matches the file the plan writes
        - each quota provider import path matches its file
    - the auth guard the generator cannot know
        - the block names one, so the file does not compile without it
        - the block names the modules the platform resolves from, for the same reason
        - and says why, where the reader is
    - an app key the generated files would refuse
        - is refused before anything is planned
        - and a valid one still plans
        - the message carries the pattern rather than a paraphrase of it
    - the quota rules come from the schema, not from a copy of them
        - the quota key pattern is the schema's
        - the minimum number of quotas is the schema's
    - an app name a human would type
        - the classes get identifiers, the catalogue keeps the words
        - and the file names follow the identifier, not the label
        - every generated class name is a valid identifier
    - the file a quota provider is written to is the file that gets imported
        - for a camel-cased key, where the two used to disagree
        - and for every spelling the schema allows
    - a root module whose last import spans several lines
        - stays intact, and the new imports go after it
        - and a side-effect import is an import too, so nothing lands above it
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
- `tests/a-generated-admin-imports-every-stylesheet.test.js`
    - every entry point imports the stylesheets the package publishes
        - the export map still publishes stylesheets
        - ${label} imports all of them
        - ${label} loads the theme after Quasar's stylesheet
        - ${label} takes them from this package, not from Quasar
- `tests/templates-import-what-exists.test.js`
    - every ui-vue subpath a template or document names can be imported
        - the templates name some subpaths
        - each one resolves through the export map
        - and the file behind it is really there

<!-- END proof -->

### SC-CFG-014 — An installation whose own tables are named differently keeps its administration

🟢 The mapping is configuration, not a reason to turn the administration off wholesale.

_Source:_ release 0.27.0

### SC-CFG-015 — Set-up commands print what they wrote, with the values and the path

🟢 So the first thing a new integrator learns is where their settings live, rather than discovering
it when one is wrong.

_Source:_ #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/cli-commands.test.js`
    - the help text
        - names every command
        - and every `init` example it prints actually runs
        - an unknown command exits 1 rather than doing nothing
    - schema check
        - a model the app never adopted is reported, and is not an error
        - a field removed from an adopted model is drift, and exits 1
        - and says nothing is missing once the fragments are applied
        - a schema that does not exist is an error, not a stack trace
    - schema apply
        - appends the selected fragments and says which
        - the enums a fragment declares arrive with its models
        - running it twice appends nothing the second time
        - a fragment selector that matches nothing is refused
    - schema migrate
        - without --name it says so instead of guessing one
        - --dry-run stops before Prisma, and says that it did
    - init
        - scaffolds the wiring, patches the module, and names the next steps
        - refuses to overwrite what is already there
        - a tsconfig on the old moduleResolution is refused before any write
        - a moduleResolution inherited through extends is refused too
        - a key the generated files would refuse is refused here, before any write
        - without a key it says which flag is missing
        - --dry-run lists the files and writes none of them
    - codemod v1-imports
        - rewrites what moved and leaves the rest alone
        - names what no longer has a home rather than guessing one
        - --dry-run reports without writing
        - it does not walk into node_modules or dist
    - codemod v1-project-key
        - takes the key out of saas.yaml and the query, and reports the schema
        - is idempotent, like the other two
    - codemod v1-rename
        - rewrites the four kinds of name and leaves the rest alone
        - reports the token it cannot decide, and leaves it
        - --dry-run reports and writes nothing
        - the package rename reaches package.json, under its own indentation
        - a second run has nothing left to do
    - codemod v1
        - runs the import rewrite and the rename, in that order
- `packages/cli/tests/init.test.js`
    - what gets written
        - the minimum is seven files, one of them a quota provider
        - each quota adds one provider, named after its key
        - --skip-hasher drops the hasher and keeps the persistence bundle
        - with a hasher the bundle wires it
        - no file goes out with an unsubstituted token
        - every template is reachable through some plan
    - the names it derives
        - a multi-word key still produces valid identifiers
        - the quota model becomes the Prisma delegate, not the model name
        - a quota without a model counts a delegate named after the key
        - the case helpers round-trip the shapes the plan relies on
    - the YAML it writes
        - quotas land under both plans, at different limits
        - there is no such thing as a plan without quotas
        - nothing has a trailing space
    - patching an existing app.module.ts
        - the admin module is registered, not merely imported
        - nothing is imported that the inserted code does not use
        - every symbol the block uses is imported
        - seals the administrator's second factor with a key from the environment
        - what was already in the array keeps its own line
        - the imports go after the last existing one
        - running it twice does nothing the second time
        - a file it cannot edit is declined, with the block to paste
        - a one-line decorator is declined, and the reason names the shape it wants
        - the limit filter is printed, not inserted
        - without persistence it comments the line instead of importing nothing
    - what the plan implies for the patch
        - a generated persistence bundle is an imported one
        - the admin module import path matches the file the plan writes
        - each quota provider import path matches its file
    - the auth guard the generator cannot know
        - the block names one, so the file does not compile without it
        - the block names the modules the platform resolves from, for the same reason
        - and says why, where the reader is
    - an app key the generated files would refuse
        - is refused before anything is planned
        - and a valid one still plans
        - the message carries the pattern rather than a paraphrase of it
    - the quota rules come from the schema, not from a copy of them
        - the quota key pattern is the schema's
        - the minimum number of quotas is the schema's
    - an app name a human would type
        - the classes get identifiers, the catalogue keeps the words
        - and the file names follow the identifier, not the label
        - every generated class name is a valid identifier
    - the file a quota provider is written to is the file that gets imported
        - for a camel-cased key, where the two used to disagree
        - and for every spelling the schema allows
    - a root module whose last import spans several lines
        - stays intact, and the new imports go after it
        - and a side-effect import is an import too, so nothing lands above it

<!-- END proof -->

### SC-CFG-037 — An installation whose plans live in the database reads its settings from the file

🟢 `dbCatalog` names `config/saas.yaml`, and the platform reads `app`, `currency`, `vatRate` or
`tax` with `timeZone`, `tenantBilling`, `marketing` and `notifications` from it; the plans and the
features come from the database. No option takes a setting as a value in code, so the file defines
them by construction rather than by agreement — an installation still passing the values does not
start, and is told what the option takes instead.

_Source:_ #331 · #217

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/platform-configuration-rules.test.js`
    - a dbCatalog that still carries the values
        - is a finding of its own, and the only one
        - a path with a value left beside it is refused too, and the finding names the value
        - an env beside the path is what the option takes
        - a blank path is the same omission spelled differently
        - a path is what the option takes, so the rule has nothing to say
- `packages/nest/tests/the-database-path-reads-its-settings-from-the-file.test.js`
    - the settings an installation with a database catalogue runs on
        - are the ones in the file dbCatalog names, every block the schema declares
        - are the ones in the file dbCatalog names where it names a tax adapter instead of a rate
        - a variable the file names resolves through the environment dbCatalog is given
        - the plans come from the database; a plans block in the file is the seed, not the catalogue
    - where the record says the values came from, on the database path
        - the absolute path of the file dbCatalog names
    - a dbCatalog that still carries the values
        - refuses the boot, naming what the option takes now
        - is one finding, not two: the name it also carries is not reported on top
        - and a blank path is the same omission
        - a value left beside the path is refused too, and named
        - a key left beside the path with nothing in it has passed nothing
    - a file that does not load
        - stops the boot with the loader's error, naming the path
        - and names the option that named it, which the loader cannot
        - is one finding beside the others, not a throw ahead of them
        - or the field it is missing, rather than a TypeError further down

<!-- END proof -->
