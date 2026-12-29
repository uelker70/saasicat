---
title: Compatibility and upgrading
---

What an integrating developer may expect when they raise a version. The whole chapter is one
promise with several consequences: a break is deliberate, announced, and accompanied by whatever
can be automated — and where it cannot be automated, it is named rather than guessed at.

### SC-COMP-001 — All packages carry one version number and move together

🟢 There is no compatibility matrix to reason about; a mixed set is a misconfiguration.

_Source:_ `CONTRIBUTING.md` · `README.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/cjs-entry-identity.test.js`
    - CJS entries share one set of objects
        - no exported name resolves to different values across entries
        - the shared bundle actually backs every entry
        - a class is shared even between entries that never import each other
- `packages/nest/tests/di-token-registry.test.js`
    - exported DI tokens live in the global symbol registry
        - @saasicat/nest${name === '.' ? '' : name}
    - token keys stay inside the shared namespace
        - every exported token key uses a known prefix
- `packages/nest/tests/platform-composition.test.js`
    - the seam is in the CJS build too
        - the composers are there, in the same order
        - and so is the export table and its one exception
- `packages/nest/tests/saasicat-module-escape-hatches.test.js`
    - platform entry class identity
        - ${name} is re-exported from @saasicat/nest/platform
- `packages/spec/tests/docs-version-pins.test.js`
    - documentation pins no package versions (they rot at every release)
    - pin detection covers every spec form npm accepts
- `packages/spec/tests/openapi-version-is-the-package-version.test.js`
    - the OpenAPI document carries the version this package publishes
- `packages/ui-vue/tests/injection-keys-are-global-symbols.test.js`
    - every Vue injection key is created with Symbol.for
        - the guard found Vue and read every file
        - there are keys and call sites to look at
        - every injection key is created with Symbol.for
        - every key a provide/inject call names is one the declaration scan found
        - every provide/inject call site was read
        - the annotated declarations survive the tree walk
    - the guard fails on what it says it covers
        - an annotated declaration
        - an InjectionKey reached through a local type alias (#158, shape 1)
        - same-file homonyms stay in their own scope (#158, shape 2)
        - a cast and a satisfies
        - a second declarator, and one behind type arguments
        - a .vue script block that closes with `&lt;/script &gt;`
        - a key exported from a .vue and provided from a .ts
        - a .vue script block that never closes
        - provide and inject imported under another name
        - a key imported through `export *` and through `export { … } from`
        - a string key is a key, and not a missing Symbol.for
        - grouping is grouping, and a decoy is not a Symbol.for
        - an assertion may contain what a type contains
        - a key reached through a property is reported, not skipped
        - a key declared outside the tree is reported, unless a peer dependency declares it
        - a used key that is not declared as an InjectionKey
        - a local binding spelled Symbol is not the global Symbol
        - a comment and a string are not call sites
        - somebody else's provide is not Vue's
        - the token count is a second reader, not the same one
- `tests/a-dependency-is-declared-once.test.js`
    - a dependency is declared once
        - the sweep finds the manifests
        - nothing is both a dependency and a devDependency
        - nothing is both a dependency and a peer
- `tests/a-first-publish-resolves-its-workspace-deps.test.js`
    - the manual first publish
        - is told to use the tool that resolves `workspace:`
- `tests/consumers-dedupe-singleton-peers.test.js`
    - a consumer resolves one copy of every singleton peer
        - the peer set is non-empty and is what we think it is
        - ${relative} dedupes them
- `tests/di-tokens-share-one-namespace.test.js`
    - registry keys share one namespace
        - the scan found the tokens
        - every key starts with saasicat/&lt;package&gt;/
        - no two declarations share a key
    - the scanner itself
        - reads single- and multi-line calls, and reports template literals
        - derives the prefix from the package directory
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
- `tests/every-published-package-is-in-the-fixed-group.test.js`
    - the release group covers everything that is published
        - there is exactly one fixed group
        - every publishable package is in it
        - the group names no package that does not exist
    - the candidate line knows every package too
        - while in pre mode, initialVersions names every publishable package

<!-- END proof -->

### SC-COMP-002 — A break is deliberate, documented, and belongs to a release that says it is breaking

🟢 It is never something a consumer discovers from a failing build after a patch release.

_Source:_ `CONTRIBUTING.md`

<!-- BEGIN proof -->

_Tested by:_

- `tests/pre-release-mode-is-documented.test.js`
    - the configured release line can reach the version it is for
        - until the stable 1.0.0, no pending changeset asks for a major
        - and the tag it uses is the tag the docs name
        - the check has a subject either way

<!-- END proof -->

### SC-COMP-003 — There is one deliberate break on the way to 1.0, and one guide for it

🟢 A single coordinated cut with a migration guide and a command that performs most of it, rather
than a long tail of deprecations.

_Source:_ `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/v1-imports.test.js`
    - the map is derived from the move, not written beside it
        - it has entries
        - every destination is on a public surface
        - every move lands on a file that exists — in this package or the one it names
        - a component that left for the tenant package is rewritten, not reported
        - a package target names a package this repository publishes
    - the four shapes a consumer meets
        - a primitive that moved into ui/
        - the shell, which left pages/ for layouts/ — under either old spelling
        - a page that only lost the second spelling
        - a page that was already right stays untouched
    - what has no new home is reported, not guessed at
        - a domain component is recognised as unreachable
        - and it survives the rewrite untouched, so the build names it
        - a primitive is not reported — it has somewhere to go
        - a page-private part under the old alias is a removal, not a page
    - rewriting a file
        - counts what it changed and leaves the rest alone
    - a prefix that moved to another package
        - the whole path below it comes along
        - the emitted specifier is not prefixed with the old package
        - a subpath that merely starts with the same letters is untouched
- `packages/cli/tests/v1-rename.test.js`
    - the table points at things that exist
        - it has entries in every section
        - every registry-key target is inside the one namespace
        - every per-entry token target is exported by that entry
        - every identifier stem resolves to the one spelling
    - the shapes a consumer meets
        - the module class and the option types
        - a stem inside a longer identifier
        - the lowercase scope and file names are not a stem
        - a registry key a consumer spelled themselves, on one line or three
        - an import specifier that looks like the ui-vue key prefix is left alone
        - the token that meant two things is renamed by the entry it came from
        - and reported, not guessed, when the entry does not say which
        - the package that stopped being only types
        - the e2e helper subpath
        - a second run changes nothing
    - reading named imports
        - single-line, multi-line, type-only and aliased forms
        - finishes on the input a backtracking expression would choke on
    - one name from two entries in one file
        - is reported, not rewritten to whichever import came last
    - a renamed package reaches the manifest
        - the dependency fields are rewritten, nothing else is
        - the optional flag follows the peer it belongs to
        - a workspace or path range is reported, not guessed at
        - a manifest without the package is returned untouched
        - the specifier rewrite stops at the package boundary
- `tests/pre-release-mode-is-documented.test.js`
    - the configured release line can reach the version it is for
        - until the stable 1.0.0, no pending changeset asks for a major
        - and the tag it uses is the tag the docs name
        - the check has a subject either way
- `tests/the-cli-runs-from-the-project.test.js`
    - the command the migration guide gives runs as written
        - no Markdown a reader copies from runs the CLI through a one-off fetch
        - no Markdown a reader copies from installs the CLI as a development dependency
        - the guide runs its codemod from the project

<!-- END proof -->

### SC-COMP-004 — The upgrade command reports what it cannot decide rather than guessing

🟢 A tool that guessed would occasionally delete a declaration of the integrator's own, and they
would find out later. It errs towards leaving work rather than removing theirs.

_Source:_ `docs/guides/upgrade-to-1.0.md`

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
- `packages/cli/tests/codemod-project-key.test.js`
    - a query parameter the admin API no longer reads
        - the only parameter takes the question mark with it
        - the first of several hands the question mark to the next
        - a later one takes its own ampersand
        - an interpolation with an ampersand inside it stays whole
        - a fragment survives the parameter in front of it
        - a call expression is simple enough to keep
    - a value the scanner would have to lex is left alone
        - a nested object inside the interpolation
        - a brace inside a string inside the interpolation
        - an interpolation that never closes
        - somebody else's endpoint keeps its parameter, and is reported
        - and the word in one of its query values does not make it ours
        - an occurrence at the very start does not end the scan
    - an object member is reported, never rewritten
        - the endpoint constant
        - a create body
        - a string-literal type member, which `tsc` accepts
        - an interface member
        - a bare-identifier value
        - the shorthand form, which used to pass in silence
        - a consumer's own object
        - several are reported in the order they appear, once per line
    - a longer identifier is somebody else's name
        - is neither rewritten nor reported
        - and neither is a suffix
    - the report names lines of the file a person will open
        - a rewrite that shortens the file does not shift the lines it reports
        - and a parameter that was removed is not also reported
    - the catalogue configuration
        - loses the top-level key and nothing else
        - an indented key of the same name is not the top-level one
- `packages/cli/tests/v1-rename.test.js`
    - the table points at things that exist
        - it has entries in every section
        - every registry-key target is inside the one namespace
        - every per-entry token target is exported by that entry
        - every identifier stem resolves to the one spelling
    - the shapes a consumer meets
        - the module class and the option types
        - a stem inside a longer identifier
        - the lowercase scope and file names are not a stem
        - a registry key a consumer spelled themselves, on one line or three
        - an import specifier that looks like the ui-vue key prefix is left alone
        - the token that meant two things is renamed by the entry it came from
        - and reported, not guessed, when the entry does not say which
        - the package that stopped being only types
        - the e2e helper subpath
        - a second run changes nothing
    - reading named imports
        - single-line, multi-line, type-only and aliased forms
        - finishes on the input a backtracking expression would choke on
    - one name from two entries in one file
        - is reported, not rewritten to whichever import came last
    - a renamed package reaches the manifest
        - the dependency fields are rewritten, nothing else is
        - the optional flag follows the peer it belongs to
        - a workspace or path range is reported, not guessed at
        - a manifest without the package is returned untouched
        - the specifier rewrite stops at the package boundary
- `tests/codemod-stylesheet-parser.test.js`
    - declarations — comments sit wherever a space may sit
        - a comment before the property does not hide the declaration
        - a comment between two declarations hides neither
        - a comment glued to the property name is still a comment
        - a commented-out rule contributes no declarations
        - an unterminated comment swallows the rest and nothing more
        - a comment opener inside a string opens no comment
        - an apostrophe inside a comment opens no string
    - declarations — the span is a byte range in the original text
        - offsets survive a comment before the declaration
        - offsets survive a comment inside the value
        - offsets survive a multi-line comment
    - declarations — structure
        - a selector colon is not a property
        - a colon inside parentheses does not split the property
        - the last declaration needs no trailing semicolon
        - nesting needs no special case — @media and :deep() are just depth
        - a custom property is a declaration like any other
    - propertyGroup — the paint job, not the value
        - the same literal lands in different groups
        - a custom property is its own group — its readers decide its role
        - a property that paints nothing is not a colour site
        - case and padding do not change the group
    - styleBlocks — only stylesheets, with their offset
        - a .css file is one block at offset 0
        - an SFC contributes one block per &lt;style&gt;, offset into the file
        - an upper-case tag is still a block
        - an end tag is read however HTML lets it be written
        - scoped and lang attributes do not hide a block
    - colourSites — what a codemod is handed
        - a template is never a site — neither its text nor its inline style
        - start/end address the literal in the original file
        - the same literal under two properties yields two different keys
        - a colour inside a comment is prose, not paint
        - a functional colour with a var() channel is a token in use, not a literal
        - sites come back in document order
    - normaliseColour — one key per colour
        - case and inner whitespace do not make a second key

<!-- END proof -->

### SC-COMP-005 — A step no command can take is named as a step the operator takes

🟢 The change to the integrator's own database is shipped as a file they run once, and the guide says
so rather than implying the command covered it.

_Source:_ `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/codemod-project-key.test.js`
    - a query parameter the admin API no longer reads
        - the only parameter takes the question mark with it
        - the first of several hands the question mark to the next
        - a later one takes its own ampersand
        - an interpolation with an ampersand inside it stays whole
        - a fragment survives the parameter in front of it
        - a call expression is simple enough to keep
    - a value the scanner would have to lex is left alone
        - a nested object inside the interpolation
        - a brace inside a string inside the interpolation
        - an interpolation that never closes
        - somebody else's endpoint keeps its parameter, and is reported
        - and the word in one of its query values does not make it ours
        - an occurrence at the very start does not end the scan
    - an object member is reported, never rewritten
        - the endpoint constant
        - a create body
        - a string-literal type member, which `tsc` accepts
        - an interface member
        - a bare-identifier value
        - the shorthand form, which used to pass in silence
        - a consumer's own object
        - several are reported in the order they appear, once per line
    - a longer identifier is somebody else's name
        - is neither rewritten nor reported
        - and neither is a suffix
    - the report names lines of the file a person will open
        - a rewrite that shortens the file does not shift the lines it reports
        - and a parameter that was removed is not also reported
    - the catalogue configuration
        - loses the top-level key and nothing else
        - an indented key of the same name is not the top-level one

<!-- END proof -->

### SC-COMP-006 — An identifier a consumer may have written down is not renamed again

🟢 The names an application injects into SaaSiCat are part of the runtime contract. They were renamed
once, at 1.0, and that rename is part of what the major version paid for.

_Source:_ ADR 0002 · `CONTRIBUTING.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/v1-imports.test.js`
    - the map is derived from the move, not written beside it
        - it has entries
        - every destination is on a public surface
        - every move lands on a file that exists — in this package or the one it names
        - a component that left for the tenant package is rewritten, not reported
        - a package target names a package this repository publishes
    - the four shapes a consumer meets
        - a primitive that moved into ui/
        - the shell, which left pages/ for layouts/ — under either old spelling
        - a page that only lost the second spelling
        - a page that was already right stays untouched
    - what has no new home is reported, not guessed at
        - a domain component is recognised as unreachable
        - and it survives the rewrite untouched, so the build names it
        - a primitive is not reported — it has somewhere to go
        - a page-private part under the old alias is a removal, not a page
    - rewriting a file
        - counts what it changed and leaves the rest alone
    - a prefix that moved to another package
        - the whole path below it comes along
        - the emitted specifier is not prefixed with the old package
        - a subpath that merely starts with the same letters is untouched
- `tests/a-promise-is-not-edited-into-another.test.js`
    - the fingerprint is the promise, not the prose around it
        - a line break is not a change
        - code formatting is not a change
        - but emphasis is, because it cannot be told from a literal
        - an identifier is read as where its chain ends
        - and swapping in an unrelated one is a change
        - the heading is part of the promise
        - an underscore inside a name is not emphasis
        - an asterisk inside a pattern is not emphasis
        - a different word is a change
    - an entry that already exists may not quietly become another
        - an untouched entry is accepted
        - a rewritten promise is refused
        - a rewritten promise the commit calls editorial is accepted
        - an editorial claim for one entry does not cover another
        - a deleted entry is refused
        - a new entry beside the old one is accepted
    - retiring an entry preserves what it said
        - superseding without touching the wording is accepted
        - rewriting the wording while superseding is refused
        - delivering a promise is not rewriting it
        - filing a delivered promise as an intention is refused
        - correcting a record that was wrong is accepted when it is claimed
        - demoting a promise to a draft is refused
        - deciding a draft is accepted
        - dropping a draft is accepted
        - a withdrawn promise coming back is refused
    - a revision answers for what it did, not what it inherited
        - a rewrite in the resolution is reported
        - a deletion in the resolution is reported
        - what came in from the other branch is not
        - what this branch had already done is not
        - a parent that never had the entry does not acquit it
        - the parent that notices need not be the first
        - an entry that only arrived with one parent is left alone
    - every field an entry has is decided about
        - the parser produces exactly the fields the guard has decided about
        - nothing is in both lists
        - the sweep is looking at a real entry
    - a supersession introduces the promise that replaces it
        - a successor that already existed is refused
        - a successor introduced by the same change is accepted
        - a supersession that was already there is left alone
        - but retargeting one that was already there is refused
        - a withdrawal naming where the ground is covered is accepted
    - a claim excuses the edit that made it, and no other
        - a claim covers the step that carries it
        - and does not reach the step after it
        - the same two edits pooled into one step would pass
    - the editorial claim is read from the commits, not from the entry
        - a trailer names one identifier
        - a trailer names several, however they are separated
        - several commits each contribute their own
        - the word inside a sentence is not a trailer

<!-- END proof -->

### SC-COMP-007 — A change that would otherwise be silent breaks the integrator's build instead

🟢 Where an integrator supplies their own data access, a new fact the platform depends on is required
rather than optional. An implementation that omitted the two cancellation dates could not tell a
subscription that ends next January from one that ended last January, and the quiet answer is that
it keeps everything.

_Source:_ `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/schema-check-report.test.js`
    - the check never prints two answers to one question
        - an enum a reported field names is not also listed as not adopted
        - and a model nothing reported still is
        - the closing advice names only what was found › a model of the application’s own under a
          platform name is not asked for fields
        - the closing advice names only what was found › a relation that deletes with the tenant is
          not asked for fields
        - the closing advice names only what was found › a missing field is
        - the closing advice names only what was found › a diverging field is asked to be reviewed,
          and nothing to be added
        - a model the persistence bundle can leave out is handed over as the option to pass
    - the models a start serving tenants needs
        - missing, are named apart with the rule that refuses the start, and not as a decision
        - missing, name beside tenantBilling every other option that needs them
        - missing, name the option the start takes in their place, where it takes one
        - beside models the bundle can do without, are kept out of the line to pass on
        - all present, with only models the bundle can do without missing, have no section
        - with everything adopted, neither section is printed
    - --serves-tenants
        - fails the check on a missing model a start serving tenants needs, naming it
        - says it cannot see a record kept through the option a line names
        - without it, the same schema passes
        - with everything a start serving tenants needs, passes
        - given a value, is refused rather than read as off
- `packages/cli/tests/schema-check.test.js`
    - parseFields
        - reads name, type and modifiers, skips attributes and comments
    - reads single-line model blocks
    - identical attributes produce no finding
    - a missing index is reported but does not fail the check
    - a missing unique constraint fails the check
    - a diverging @@map fails the check as a name clash, naming both tables
    - whitespace and attribute options do not create false findings
    - extra consumer indexes are not reported
    - a cascade from the tenant onto the contract fails the check, naming the relation
    - a restriction, no relation, or a commented one passes
    - while a model the fragments point at the tenant keeps its cascade
    - the shipped fragments keep the contract past its tenant
    - its relation field is not reported as missing, in either direction
    - and the field is required again as soon as the model is adopted
    - and the shipped fragments really carry such a relation
    - and a narrowed run behaves like a full one, given the shipped models
    - a type neither schema declares is still drift
    - a model left out of a fragment whose other model is adopted fails, naming both
    - an optional model may be left out of an adopted fragment
    - a fragment left out whole is a decision, not drift
    - a model adopted alone counts for its fragment, whichever it is
    - without the fragments named, no fragment is held to being whole
    - parseEnumValues
        - reads members and ignores attributes
        - reads members sharing one line
    - parseSchema
        - separates models from enums
        - commented-out relations are not fields
    - checkSchema
        - identical schema has no drift
        - consumer extensions are not drift
        - missing field in an adopted model fails
        - absent model is informational, not a failure
        - missing enum value in an adopted enum fails
        - absent enum is informational, not a failure
        - type change is a mismatch
        - String replaced by a locally declared enum is allowed
        - String[] replaced by a local enum list is allowed
        - a non-String spec type is not substitutable by an enum
        - a consumer widening a required field to nullable is a mismatch
        - a consumer tightening a nullable field to required is allowed
        - list change is a mismatch
    - parser hardening (review findings)
        - a commented-out @@unique or @@map counts as absent, not present
        - a brace inside a string default does not close the model early
        - a // inside a string literal is not treated as a comment
        - indexed field arguments are parsed past their parentheses
        - @@map survives the comment strip
    - blankStringLiterals
        - blanks contents, keeps quotes and length
        - handles escaped quotes without leaving the string early
        - leaves a line without strings untouched
        - is linear on pathological input
    - the shipped fragments
        - the subscriber fragment is one unit: the shipped repository writes all of it

<!-- END proof -->

### SC-COMP-008 — An implementation offers only what it can actually answer

🟢 Declaring an operation and then failing inside it turned a recoverable fallback into a server
error on three tenant-facing routes. Where the underlying store cannot answer, the operation is
absent and the platform falls back.

_Source:_ release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/codegen-drift.test.js`
    - Q.4 Codegen drift gate
        - every schema has a generated file, and every generated file a schema
        - a schema with no title is refused rather than generated as undefined
        - ${genFile} is in sync with ${file}
- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - where the administration offers to delete a tenant
        - with the tenants and their billing, its manifest announces it beside where a deletion
          stands
        - without ${without}, there is neither the offer nor a route
        - every entry a deletion writes to the audit log has a sentence in the manifest
- `packages/nest/tests/an-operator-reads-which-changes-were-not-made.test.js`
    - where it is announced
        - with the tenants and their billing, beside the route
        - without ${without}, there is neither the announcement nor the route
        - an application that hands over no way to read its log starts, and leaves the change to the
          run first
        - where the platform ${contracts}, a change nobody tried of a tenant that never had one is
          ${told}
        - an application that lets nothing make scheduled changes is told so, not that no attempt is
          on record
- `packages/spec/tests/openapi-version-is-the-package-version.test.js`
    - the OpenAPI document carries the version this package publishes
- `tests/dist-is-self-contained.test.js`
    - dist/ contains exactly what the entry points reach
        - every package that builds was swept
        - ${pkg.name}: the export map names entry points that exist
        - ${pkg.name}: every export target the manifest commits to is on disk
        - ${pkg.name}: every relative reference inside dist/ resolves
        - ${pkg.name}: no emitted file is unreachable
- `tests/export-map-matches-filesystem.test.js`
    - package.json#exports matches the filesystem
        - the sweep finds the packages it claims to check
        - ${pkg.name}: exports its own package.json
        - ${pkg.name}: every non-wildcard target exists
        - ${pkg.name}: every wildcard pattern resolves to something
        - ${pkg.name}: a require condition never hands out an ESM .d.ts
        - ${pkg.name}: files[] covers every exported path
    - the ui-vue source subpaths stay curated
        - no NEW subpath duplicates a target
- `tests/openapi-covers-the-implementation.test.js`
    - the OpenAPI document describes the implementation
        - both sweeps reach what they claim to read
        - every admin route the platform serves is documented
        - every documented operation is served by the platform or declared app-served
        - nothing is marked app-served that the platform actually serves
        - a controller with a computed path says which document covers it
- `tests/public-options-name-only-what-we-publish.test.js`
    - a public option type names only types this package publishes
        - the sweep found the components and their interfaces
        - every Quasar type in an exported interface is re-exported
- `tests/the-api-schema-names-why-a-deletion-is-held.test.js`
    - the admin API schema for a deletion
        - names every reason a deletion does not go on that a page is told, and no other
        - names the parts of the commercial record a halt can name
        - names what the platform holds a deletion for past its day
        - names the kinds of reason an operator gives, and how long a reason is
        - names every code the operator’s own deletion is refused with
- `tests/vue-entry-is-complete.test.js`
    - the vue entry publishes exactly the layer the main entry re-exports
        - there is a layer to compare
        - the two lists are the same
        - the vue entry re-exports nothing outside its own layer

<!-- END proof -->

### SC-COMP-009 — Shipped source stays within a language level an integrator's toolchain can read

🟢 Their compiler reads it, not SaaSiCat's. Raising that floor breaks consumers below it and is a
deliberate, announced change — never a way to make a build pass.

_Source:_ `CONTRIBUTING.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/module-resolution.test.js`
    - readEffectiveModuleResolution
        - reads the live value, not the commented-out one above it
    - follows extends to a base config that sets the old resolution
    - a local value overrides the inherited one
    - returns null when nothing in the chain sets it
    - returns null for a config TypeScript cannot parse, or none at all
    - judgeModuleResolution
        - accepts the three kinds that resolve subpath exports, and unset
        - refuses node10 and classic, naming the setting the reader knows it by
- `packages/create-saasicat-admin/tests/scaffold-typechecks.test.js`
    - a scaffolded admin type-checks against the ui-vue it was scaffolded for
        - vue-tsc accepts the templates as written
- `packages/ui-vue/tests/component/sfc-compiles.test.ts`
    - every SFC compiles
        - the sweep finds the files it claims to check
        - no file fails the SFC compiler
- `packages/ui-vue/tests/composables-survive-the-server.test.js`
    - the premise holds: there is no document here
    - an initially-open dialog renders on the server
        - it does not reach for a document that is not there
        - the markup it emits is still named
    - a wizard renders on the server
        - the step machine needs no document to say where it is
    - the brand bridge on a server
        - applying a brand colour is a no-op, and so is undoing it

<!-- END proof -->

### SC-COMP-010 — An integrator's own data access translates; it does not decide

🟢 Domain rules live above the storage layer, which is what keeps two implementations
interchangeable. An implementation that decides something — filtering on its own, defaulting a
status — moves a rule to where the other one does not have it.

_Source:_ ADR 0007

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/a-confirmation-is-written-on-its-guard.test.js`
    - where a confirmation stands, as Drizzle writes it
        - a rendering is one insert that leaves one recorded before alone
        - a rendering recorded before under another checksum is refused, and none at all is said
        - ${what} is one update on its guard, answered by whether it took the row
        - a rendering is replaced in place of the recorded checksum while nothing is archived
        - a replacement sets the file alone, and leaves the operation recorded first
        - the operations the confirmations recorded are read as their distinct values, at most two
        - the contracts due one are the contracts marked due, joined to their confirmation
        - a confirmation is found by its contract, and nothing where none is recorded
    - each contract’s standing, as Drizzle reads it
        - is the contracts asked for, joined to their confirmation, by id
        - of no contract asks nothing
    - the Drizzle archive of the confirmations
        - stores a file by one insert, and compares one stored before by its checksum
        - reads a file back as it was archived, and nothing where none is
        - says what would let a kept confirmation change, from the enabled triggers
    - a contract superseded, as Drizzle writes whether it stays due a confirmation
        - replaced before it begins, it is due none any more
        - after it ran, what it was written with is left alone
- `packages/adapter-drizzle/tests/a-join-takes-its-locks-in-turn.test.js`
    - a join holds
        - both subscribers, the chains, the credits and the contracts, then both subscribers again,
          before it reads
        - no chain of a written-off invoice and no write-off where the schema keeps none
        - no lock on a table the schema leaves out
        - reads the write-offs of the invoices of both subscribers
- `packages/adapter-drizzle/tests/a-reduction-is-written-in-statements.test.js`
    - a beginning
        - locks the subscriber, asks for a linked tenant, then writes past a reduction already open
        - writes nothing where a tenant is linked
        - answers that one is under way where the unique key let no row through
    - a claim
        - is one update naming an open reduction no run holds freshly
        - that changed nothing answers null
        - is let go only where it is still the one taken
    - a customer the gateway confirmed gone
        - is marked under the lock of the reduction’s row
        - is not written where ${what}
    - what a run met and what is read
        - a failure is one update of an open reduction that counts the attempt
        - the open reduction is the one not closed, or none
        - the subscribers whose reduction is under way are those with one not closed, a page after
          the last
        - a subscriber’s reductions are listed the latest begun first
    - the candidates
        - are asked for in one statement that names every contact field a reduction empties
        - begin with the first where no page is named, and ask for no join where the schema keeps
          none
    - whether a subscriber holds something to forget
        - is asked of that subscriber alone, by the lines of the candidates and whether a tenant is
          linked or not
    - the gateway customers of a subscriber
        - are read from its payment methods and setups
    - a close
        - locks the subscriber, then the reduction, and shrinks: rows at the customers gone, then
          the record
        - forgets nothing where a tenant is linked by then, and says so
        - abandons without asking for a tenant, and deletes no row where no customer was confirmed
          gone
        - answers null and writes nothing where ${what}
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
- `packages/adapter-drizzle/tests/a-tenants-subscription-is-read-on-one-connection.test.js`
    - the subscription and its version are both read on the transaction
- `packages/adapter-drizzle/tests/drizzle-adapters.test.js`
    - schema table map
        - table names match the canonical @@map names
        - camelCase column names are preserved (no snake_case mapping)
    - drizzlePersistence()
        - instance db → ready instances; declared capabilities
        - token db → factory specs injecting the token
        - hasher instance + instance db enables provisioning
        - transaction runner passes the drizzle tx through as context
- `packages/adapter-drizzle/tests/integration/persistence-contract.integration.test.js`
    - a deletion counts a subscriber's commercial record in the tables the schema has
        - a model the schema does not adopt counts 0, and its table is not asked
- `packages/adapter-drizzle/tests/the-archived-invoice-documents-are-read.test.js`
    - the invoices whose document is archived
        - are read by one statement over the ids asked for, the archived ones only
        - of no invoice asks nothing
- `packages/adapter-prisma/tests/a-join-takes-its-locks-in-turn.test.js`
    - a join holds
        - both subscribers, the chains, the credits and the contracts, then both subscribers again,
          before it reads
        - no chain of a written-off invoice and no write-off where the schema keeps none
        - no lock on a table the schema leaves out
        - reads the earlier subscriber’s write-offs and those the subscriber joined brings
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
- `packages/adapter-prisma/tests/prisma-adapters.test.js`
    - PrismaMfaAdapter
        - secret roundtrip incl. enabledAt handling
    - PrismaAuditAdapter
        - write maps actor to userId + actorTag on audit_logs
        - write keeps the tenant it is handed
        - write without changes defaults to {}
    - PrismaAuditQueryAdapter
        - maps wildcard actorTag, pagination and row → AuditEntry
        - an entry tagged ${actorTag} names ${userEmail ?? 'no address'}
    - AsyncLocalRlsBypassAdapter
        - isBypassActive only inside runWithBypass
    - PrismaTransactionRunner
        - run passes the interactive tx client through as context
    - PrismaSubscriptionRepository
        - findByTenantId maps row + plan version to SubscriptionRecord
        - findByTenantIdLocked takes the FOR NO KEY UPDATE lock inside the tx
        - countByPlanVersionId counts the version bound and the one a scheduled change binds, in one
          count
        - countActiveByPlanKey aggregates by authoritative PlanVersion identity
    - PrismaSubscriptionUsageAdapter
        - maps the canonical subscription to the tenant billing display form
        - reads the subscription, its version and the plan on the transaction it is handed
        - the version of a scheduled change › a schema without the column answers nothing, not "none
          scheduled"
        - the version of a scheduled change › a change that names no version answers null
        - the version of a scheduled change › a change that names a version answers it
        - lists the subscriptions on earlier versions of a plan, each with its tenant, in two reads
        - finds a plan stored by row id through its key, and a key no plan has lists nobody
    - PrismaPlanVersionRepository
        - findActive reads the version on sale at the moment asked and maps the record
    - PrismaPromoCodeRepository
        - claimSlot issues the atomic guarded UPDATE
        - releaseSlot floors at 0 and reactivates EXHAUSTED
        - create normalizes the code and hands the decimal over as written
        - findByCode finds a deleted code too, since its name stays taken
        - update persists every field editable in the Admin promo page
        - expireDueCodes targets live ACTIVE/PAUSED codes with validUntil &lt; now
    - PrismaPromoCodeRedemptionRepository
        - create maps defaults and double redemption rejects
    - PrismaSuperAdminBootstrapAdapter
        - createSuperAdmin hashes the password and lowercases the email
        - duplicate email throws PlatformUserExistsError
    - PrismaPlanCatalogImportSink
        - upsertPlanVersion is idempotent and supersedes older live versions on publish
    - PrismaPlanCatalogReadSink
        - loadSnapshot maps rows to wire formats with ISO dates and defaults
    - prismaPersistence() bundle repositories
        - the catalogue and the entitlement slice both answer the version on sale
    - prismaPersistence()
        - token client → factory specs injecting the token
        - instance client → ready instances; hasher instance enables provisioning
        - rlsIntegration binds the port its adapters answer to, on one extended client
        - a client given as a token is extended where it is resolved
        - without rlsIntegration the adapters get the client as it is
        - token client + hasher token → provisioning factory injecting both
    - PrismaSubscriptionContractRepository.listRunningIssuers
        - asks for the running ones, oldest first, four columns, capped
        - a contract with no issuer copy says so rather than inventing one
- `packages/adapter-prisma/tests/prisma-applied-settings.repository.test.js`
    - the one row
        - the first record is an insert keyed on the installation id that skips a duplicate
        - a replacement is one update keyed on the id and the fingerprint that was read
        - a guard the row no longer matches answers false, and the row stands
        - reads back what was written, and null before anything was
        - a JSON column that is not an object reads as no settings, not as a crash
    - the changes
        - a change is written inside one transaction with the record it supersedes
        - a change whose record has moved on writes nothing and answers null
        - a listing is by the recorded order and passes the acknowledgement filter and the limit
          through
        - an acknowledgement is one guarded update, so the first one stands
- `packages/adapter-prisma/tests/prisma-contract-confirmation.test.js`
    - where a contract’s confirmation stands, as the Prisma adapter writes it
        - ${what}: one guarded update
        - a guarded write that takes no row answers false
        - a rendering is inserted conflict-free, and the one found instead is compared by its
          checksum
        - a rendering neither written nor found is said
        - a rendering replaced in place of the one recorded is read back, and nothing where none was
        - a replacement writes the file alone, and leaves the operation recorded first
        - the operations the confirmations recorded are read as their distinct values, at most two
        - the contracts due one are read over the contracts, those for the mail over the
          confirmations, page by page
        - a confirmation is found by its contract, and nothing where none is recorded
    - each contract’s standing, as the Prisma adapter reads it
        - is read over the contracts asked for, with their confirmation, by id
        - of no contract asks nothing
    - the Prisma archive of the confirmations
        - stores a file once, and compares one stored before by its checksum
        - reads a file back as bytes of its own, and nothing where none is kept
        - says what would let a kept confirmation change, from the enabled triggers of its table
    - a contract superseded, as the Prisma adapter writes whether it stays due a confirmation
        - what
- `packages/adapter-prisma/tests/prisma-installation-mark.repository.test.js`
    - PrismaInstallationMarkRepository
        - the mark is the one row under its fixed id, read column by column
        - no row is no mark
        - marking leaves the refusal to the primary key, and answers what stands after it
        - a row gone after the insert is an error, not a mark that was never written
        - a replacement is guarded on the identifier and the operation the caller read
        - a replacement that matched nothing answers null and reads nothing back
- `packages/adapter-prisma/tests/prisma-invoice-collection.repository.test.js`
    - writing an invoice’s next attempt
        - the first is started in the invoice’s turn after its attempts were read
        - none is started where another invoice of its chain holds it back
        - no first attempt is started where the invoice has one, and nothing is written
        - a planned one is written for its day, the day as midnight UTC, on the caller’s transaction
        - no planned one is written after another attempt than the one it follows
        - an invoice that does not exist is refused
    - a write that names the state it expects
        - what
        - a planned attempt is taken up as sent, or withdrawn, in the invoice’s turn
        - a planned attempt is taken up as sent once, and read back as written
        - nothing is written for an invoice that owes nothing, started, planned or sent
    - reading
        - the invoices due and the invoices another payment method can collect are raw queries
        - the failed and the reversed attempts not followed up are listed by id
        - the planned and the unsettled attempts are listed by id, page by page
        - an attempt, an invoice’s attempts and the accounts in use read back as records
- `packages/adapter-prisma/tests/prisma-invoice-document.test.js`
    - where an invoice’s document stands, as the Prisma adapter writes it
        - a rendering is written conflict-free on the invoice and answered as written
        - a rendering recorded before is answered where its checksum is this one, and refused where
          it is another
        - a rendering neither written nor found is said, rather than answered as nothing
        - a rendering is replaced only in place of the checksum read, while nothing is archived
        - the archive’s confirmation is written only for the recorded checksum, once
        - the mail is claimed, recorded and let go each by one write on the claim it names
        - the waiting lists are read page by page, after the id given
        - the invoices whose document is archived are read out of those asked for, and none asked
          for asks nothing
        - where it stands is read by the invoice, and nothing where none is recorded
    - the Prisma archive
        - stores a file conflict-free, and asks for nothing more where it was written
        - a file stored before is the same write where its checksum is this one, and refused where
          it is another
        - reads a file back as bytes of its own, and nothing where none is kept
        - says what would let a kept file change, from the enabled triggers of its table
- `packages/adapter-prisma/tests/prisma-maintenance-window.repository.test.js`
    - PrismaMaintenanceWindowRepository
        - the open window is the one that has not ended, read column by column
        - recent windows are the newest first, up to the limit
        - opening leaves the refusal to the index, under an id of its own
        - a move is guarded on the window being open and at the stage the caller read
        - a move that matched nothing answers null and reads nothing back
- `packages/adapter-prisma/tests/prisma-subscriber-shrink.repository.test.js`
    - a beginning
        - locks the subscriber, asks for a linked tenant, then writes — all on the caller’s
          transaction
        - writes nothing where a tenant is linked
        - answers that one is under way where the unique key let no row through
    - a claim
        - is one update naming an open reduction no run holds freshly, then reads it
        - that changed nothing answers null, and reads nothing
        - is let go only where it is still the one taken
    - a customer the gateway confirmed gone
        - is marked under the lock of the reduction’s row, in one transaction
        - is not written where ${what}
    - what a run met and what is read
        - a failure is one update of an open reduction that counts the attempt
        - the subscribers whose reduction is under way are the ones with one not closed, a page
          after the last
        - the open reduction is read on the transaction it is given
        - a subscriber’s reductions are listed the latest begun first
    - the candidates
        - are asked for in one statement that names every contact field a reduction empties
        - begin with the first where no page is named
        - leave out a subscriber joined into another, and fill the page from what follows
        - are a full page at most, and what a later page would hold is left to it
        - ask for no join where the schema keeps none
    - whether a subscriber holds something to forget
        - is asked with the statement of the candidates, of that subscriber alone and whether a
          tenant is linked or not
    - the gateway customers of a subscriber
        - are read from its payment methods and setups on the transaction given
    - a close
        - locks the subscriber, then the reduction, and shrinks: rows at the customers gone, the
          contact, the record
        - forgets nothing where a tenant is linked by then, and says so
        - abandons without asking for a tenant or touching the contact
        - deletes no row where no customer was confirmed gone, and writes no contact that is empty
          already
        - answers null and writes nothing where ${what}
- `packages/adapter-prisma/tests/prisma-subscription-invoice.repository.test.js`
    - PrismaSubscriptionInvoiceRepository
        - issuing draws the year’s next number and writes the invoice with it, in one transaction
        - days reach their date columns as midnight UTC, amounts as two-place text
        - a direct debit’s collection date reaches its date column as midnight UTC, its payment
          method as it is
        - an invoice that is not collected leaves its payment out, which Prisma writes as NULL, and
          its date NULL
        - a line the unique key left unwritten refuses the invoice by code, naming the charge
        - a year whose row cannot be raised is said, rather than numbered from nothing
        - on the caller’s transaction it opens none of its own, and writes inside a savepoint
        - a refusal on the caller’s transaction rolls back to the savepoint before it is thrown
        - the due subscriptions are asked for after the page given, or from the start
        - the charges left to invoice are those on no invoice line, in the journal’s order
        - reads ask for the lines in their order and what the invoice corrects, and the prefixes two
          at most
- `packages/adapter-prisma/tests/prisma-subscription-notice.repository.test.js`
    - PrismaSubscriptionNoticeRepository
        - a claim records the notice where it is new, then takes it in one guarded update
        - a claim that takes no row answers null without reading
        - a confirmation and a release name the claim they hold
        - a confirmation of a notice whose recipients were forgotten writes how many, not whom
        - a confirmation that finds the claim gone answers false
        - a tenant's recipients are forgotten in one statement, for that tenant and not yet
          forgotten
        - what was delivered is read as sent, and a delivery nobody can read stops the read
        - the subscriptions told of a subject are the delivered ones
- `packages/adapter-prisma/tests/prisma-tenant-access-hold.repository.test.js`
    - PrismaTenantAccessHoldRepository
        - a tenant's open reasons are the ones not lifted, read column by column
        - many tenants are read in one query, and none asks nothing
        - a reason is recorded under an id made here, the index deciding a second
        - a lift asks for a reason still open, and one already lifted answers null
        - the tenants held back by some kinds are read once each, from open reasons
        - every reason of a tenant is read, the lifted ones too, oldest first
        - a record and a lift given a transaction write on it, not on the client
        - a lock is taken on the row in the transaction, and the reason read open only after it
        - the actors are replaced row by row, by id, and nothing else is written
        - a tenant's notes are emptied in one write, on the rows that have one, and nothing else
        - a row with a kind the platform does not know is refused
- `packages/adapter-prisma/tests/prisma-tenant-deletion.repository.test.js`
    - PrismaTenantDeletionRepository
        - a beginning writes the record, its stores and its kept lines in one transaction of its own
        - a tenant begun already writes nothing more and answers null
        - a beginning given the caller's transaction writes on it and opens none
        - a claim names the open record and the lease, and one that takes no row reads nothing
        - a renewal and a release name the claim they hold
        - a store's counts are written only by the call that marked it counted
        - a confirmation is written where none is yet
        - a failure counts its attempt in the statement that records it, its moment as text
        - a failure that halts names the halt, and one that does not leaves a halt kept as it is
        - the commercial record is written to the column it was counted for
        - a close names the open record, on the transaction given
        - the records are read by tenant, or by subscriber the most recently begun first
        - the commercial record counts each part of one subscriber
        - a model the schema does not adopt counts 0 and is not asked
        - a model the client lacks and nobody said is left out is an error, not a 0
- `packages/core/tests/canonical-rows-become-records.test.js`
    - a plan row becomes a plan record
        - dates leave as ISO strings, and an undeleted plan says so
        - a soft-deleted plan carries the date it was deleted on
    - a plan version row becomes a version record
        - the plan key is the one passed, not the one on the row
        - prices survive as strings, whatever the driver handed over
        - the dates that decide what is on sale leave as ISO strings, and an absent one as null
        - publishedChanges that is not an array reads as null
        - a quota written as a string is the number it says
        - and one nothing can read stays, so the diff can tell it from absent
        - features and quotas drop entries of the wrong type
        - a JSON column holding nothing usable reads as empty, not as a crash
    - a contract row becomes a contract record
        - dates stay Date objects — a contract record is not a wire format
        - the lines it is handed become its lines
        - an entitlement snapshot that is not an object reads as null
        - snapshot arrays that are not arrays read as empty
        - terms that are not an object read as null
        - its days of notice read as they were recorded, none included
        - days of notice that are ${what} stop the read, naming the contract
        - the version of its terms reads as it was recorded, none included
        - when its terms were agreed reads as it was recorded, and a moment that is none stops the
          read
        - a version of its terms that is ${what} stops the read, naming the contract
    - a line item row becomes a line item record
        - money becomes a number, from a string or from a Decimal
        - the currency and the tax come back as the row recorded them
        - a discount line keeps its negative tax
        - an amount arrives with the cent it left with
        - and the guarantee stops where the column does
        - the commitment date and the metadata survive both ways round
        - a features snapshot of mixed types keeps only the strings
        - a quota written as a string is the number it says
        - and one nothing can read stays declared rather than vanishing
- `packages/nest/tests/saasicat-persistence.test.js`
    - SaaSiCatModule persistence bundle
        - forRoot wires from a bundle without individual adapters
        - missing core adapters are reported by name
        - entitlement pulls repositories + transaction runner from the bundle
        - entitlement without required capabilities fails fast at boot
        - explicit adapters combine with a bundle
        - DB hydration reads the settings from the file dbCatalog names, and the plans from the sink
        - DB hydration without dbCatalog fails fast instead of loading an empty catalog
        - DB hydration with the values typed into dbCatalog is refused, naming what it takes now
        - the mega module COMPILES through Nest DI with a bundle (boot smoke)
        - bundle without entitlement slice still requires repositories for entitlement
        - the high-level standard stack wires catalog and tenant billing from one bundle
        - the high-level standard stack compiles through Nest DI
- `packages/nest/tests/the-module-hands-over-what-it-was-given.test.js`
    - SubscriptionBundleModule.forRoot
        - says nothing about the term when the consumer said nothing
        - hands over a term the consumer did configure
        - hands over an explicit zero rather than treating it as unset
        - and the services then commit the tenant to nothing

<!-- END proof -->

### SC-COMP-011 — Every data-access implementation is held to the same executable contract

🟢 Against a real database, covering the behaviours that only appear under concurrency. "Atomic"
means four different things to four implementations, and prose could not settle it.

_Source:_ ADR 0007

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/persistence-contract.integration.test.js`
    - the database archive says whether it keeps what it holds
        - built from the reference schema alone, it names the triggers it lacks
        - with the migration applied, it keeps what it holds
        - with one of its triggers disabled, it names that one
    - the terms archive says whether it keeps the versions it holds
        - built from the reference schema alone, it names both triggers
        - with the migration applied, nothing
        - with the one against a truncate disabled, that one
    - the confirmation archive says whether it keeps the confirmations it holds
        - without the migration, the triggers it lacks
        - once the migration ran, none
        - with the one against an update or a delete disabled, that one
    - a join says what would let a subscriber joined be given a row
        - names a table whose trigger does not fire, and none where every one does
    - a deletion counts a subscriber's commercial record in the tables the schema has
        - a model the schema does not adopt counts 0, and its table is not asked
    - drizzle-specific schema interop
        - text-declared enum columns round-trip against Postgres enum types
        - the required planVersionId constraint bites through the drizzle write path
- `packages/adapter-drizzle/tests/the-query-map-describes-the-real-tables.test.js`
    - every table in the query map
        - there is more than one, so a broken scan cannot pass by finding none
        - ${table} declares exactly the canonical columns
- `packages/adapter-prisma/tests/integration/persistence-contract.integration.test.js`
    - the database archive says whether it keeps what it holds
        - built from the reference schema alone, it names the triggers it lacks
        - with the migration applied, it keeps what it holds
        - with one of its triggers disabled, it names that one
    - the terms archive says whether it keeps the versions it holds
        - built from the reference schema alone, it names both triggers
        - with the migration applied, nothing
        - with the one against an update or a delete disabled, that one
    - the confirmation archive says whether it keeps the confirmations it holds
        - built from the reference schema alone, it names both triggers
        - with the migration applied, nothing
        - with the one against a truncate disabled, that one
    - a create the store refuses
        - a marketing projection for a target and locale that has one is refused by code
        - a unique index of the application's own is not reported as a key taken
        - leaves the caller's transaction usable, where a failed insert would abort it
    - an entry added to the catalogue
        - is written where its key is free
        - leaves the one that holds its key as it is, and says so
        - is written once where two starts add it at the same moment
    - canonical schema structure
        - partial unique draft indexes exist
        - one draft per plan lineage is enforced by the database
        - subscriptions require planVersionId
    - a join says what would let a subscriber joined be given a row
        - names a table whose trigger does not fire, and none where every one does
        - names a model the client was generated without, which it would leave rows in
- `packages/adapter-prisma/tests/prisma-adapters.test.js`
    - PrismaMfaAdapter
        - secret roundtrip incl. enabledAt handling
    - PrismaAuditAdapter
        - write maps actor to userId + actorTag on audit_logs
        - write keeps the tenant it is handed
        - write without changes defaults to {}
    - PrismaAuditQueryAdapter
        - maps wildcard actorTag, pagination and row → AuditEntry
        - an entry tagged ${actorTag} names ${userEmail ?? 'no address'}
    - AsyncLocalRlsBypassAdapter
        - isBypassActive only inside runWithBypass
    - PrismaTransactionRunner
        - run passes the interactive tx client through as context
    - PrismaSubscriptionRepository
        - findByTenantId maps row + plan version to SubscriptionRecord
        - findByTenantIdLocked takes the FOR NO KEY UPDATE lock inside the tx
        - countByPlanVersionId counts the version bound and the one a scheduled change binds, in one
          count
        - countActiveByPlanKey aggregates by authoritative PlanVersion identity
    - PrismaSubscriptionUsageAdapter
        - maps the canonical subscription to the tenant billing display form
        - reads the subscription, its version and the plan on the transaction it is handed
        - the version of a scheduled change › a schema without the column answers nothing, not "none
          scheduled"
        - the version of a scheduled change › a change that names no version answers null
        - the version of a scheduled change › a change that names a version answers it
        - lists the subscriptions on earlier versions of a plan, each with its tenant, in two reads
        - finds a plan stored by row id through its key, and a key no plan has lists nobody
    - PrismaPlanVersionRepository
        - findActive reads the version on sale at the moment asked and maps the record
    - PrismaPromoCodeRepository
        - claimSlot issues the atomic guarded UPDATE
        - releaseSlot floors at 0 and reactivates EXHAUSTED
        - create normalizes the code and hands the decimal over as written
        - findByCode finds a deleted code too, since its name stays taken
        - update persists every field editable in the Admin promo page
        - expireDueCodes targets live ACTIVE/PAUSED codes with validUntil &lt; now
    - PrismaPromoCodeRedemptionRepository
        - create maps defaults and double redemption rejects
    - PrismaSuperAdminBootstrapAdapter
        - createSuperAdmin hashes the password and lowercases the email
        - duplicate email throws PlatformUserExistsError
    - PrismaPlanCatalogImportSink
        - upsertPlanVersion is idempotent and supersedes older live versions on publish
    - PrismaPlanCatalogReadSink
        - loadSnapshot maps rows to wire formats with ISO dates and defaults
    - prismaPersistence() bundle repositories
        - the catalogue and the entitlement slice both answer the version on sale
    - prismaPersistence()
        - token client → factory specs injecting the token
        - instance client → ready instances; hasher instance enables provisioning
        - rlsIntegration binds the port its adapters answer to, on one extended client
        - a client given as a token is extended where it is resolved
        - without rlsIntegration the adapters get the client as it is
        - token client + hasher token → provisioning factory injecting both
    - PrismaSubscriptionContractRepository.listRunningIssuers
        - asks for the running ones, oldest first, four columns, capped
        - a contract with no issuer copy says so rather than inventing one
- `packages/cli/tests/migration-constraints.test.js`
    - which migration the constraints belong to
        - the one that appeared between the two listings
        - nothing new means nothing to append to, even with migrations present
        - directories that are not migrations are not candidates
        - the newest of several, when a run somehow produced two
        - no migrations at all is not an error, it is nothing to do
    - appending them
        - the statements land after the tables
        - it says where the copy came from
        - running it twice appends once
        - a migration that already has them is recognised
        - a migration without a trailing newline still gets a separating one
    - only the constraints this schema has tables for
        - reads the table off each statement
        - keeps the ones whose table is present
        - keeps everything when every table is present
        - a statement it cannot read is kept, not dropped
        - nothing applicable appends nothing at all
    - the table is read from the statement, not from the words around it
        - a word after "on" in a comment is not a table
        - the block keeps its comments when it is kept
        - "on" inside a CHECK is not a table
        - a quoted table, written against its column list, is read
        - an index without a name, on ONLY a schema-qualified table, is read
        - ALTER TABLE IF EXISTS ONLY reads the table after the keywords
        - a sequence and a setval address no table, so nothing leaves them out
        - a separator inside a string or a quoted name does not end the statement
        - a separator in a comment does not end the statement
    - what is left out is named
        - each left-out block with its constraint and the table the schema lacks
        - only the tables that are missing, not every table the block addresses
        - the report says one line for each, and nothing when none is left out
        - a block without a name is still named by its tables
        - several missing tables are named together
    - what step 3 did, and whether step 4 may follow
        - only a failure stops the command
        - "before applying" is said exactly when the command will not apply
        - a failure says where the SQL is, because the operator now needs it
        - nothing to append is not a failure
        - every outcome carries a message and a decision
- `packages/core/tests/canonical-rows-become-records.test.js`
    - a plan row becomes a plan record
        - dates leave as ISO strings, and an undeleted plan says so
        - a soft-deleted plan carries the date it was deleted on
    - a plan version row becomes a version record
        - the plan key is the one passed, not the one on the row
        - prices survive as strings, whatever the driver handed over
        - the dates that decide what is on sale leave as ISO strings, and an absent one as null
        - publishedChanges that is not an array reads as null
        - a quota written as a string is the number it says
        - and one nothing can read stays, so the diff can tell it from absent
        - features and quotas drop entries of the wrong type
        - a JSON column holding nothing usable reads as empty, not as a crash
    - a contract row becomes a contract record
        - dates stay Date objects — a contract record is not a wire format
        - the lines it is handed become its lines
        - an entitlement snapshot that is not an object reads as null
        - snapshot arrays that are not arrays read as empty
        - terms that are not an object read as null
        - its days of notice read as they were recorded, none included
        - days of notice that are ${what} stop the read, naming the contract
        - the version of its terms reads as it was recorded, none included
        - when its terms were agreed reads as it was recorded, and a moment that is none stops the
          read
        - a version of its terms that is ${what} stops the read, naming the contract
    - a line item row becomes a line item record
        - money becomes a number, from a string or from a Decimal
        - the currency and the tax come back as the row recorded them
        - a discount line keeps its negative tax
        - an amount arrives with the cent it left with
        - and the guarantee stops where the column does
        - the commitment date and the metadata survive both ways round
        - a features snapshot of mixed types keeps only the strings
        - a quota written as a string is the number it says
        - and one nothing can read stays declared rather than vanishing
- `packages/nest/tests/create-saasicat-test-module.test.js`
    - createSaaSiCatTestModule
        - returns a DynamicModule with a test host
        - default stubs are no-op capable
        - overrides can replace individual adapters
- `packages/nest/tests/saasicat-persistence.test.js`
    - standard adapters
        - SubscriptionPlanResolver only grants active subscriptions
        - QuotaProvidersUsageSnapshot reuses every quota counter
- `packages/persistence-testing/tests/a-race-does-not-go-by-the-clock.test.js`
    - a call that goes on beside a lock
        - is found to go on where it is slow
        - is failed where it lands only once the lock is let go, naming the limit
    - a call that waits for a lock
        - is found not to wait on a store without locks, where it arrives ${arrives}
        - that fails is reported as the failure it is
        - is found to wait on a store that locks its rows, however late it asks
        - is found to wait where the harness cannot say so before the lock is let go
        - ends the hold as soon as the harness says that it waits
    - a call asked for once the first has written
        - comes second, however late the first writes
- `packages/persistence-testing/tests/gaps-are-declared.test.js`
    - a part the harness does not provide
        - the runs report counts at all
        - fails its scenarios when it is not declared, naming the declaration
        - fails the declaration check too, naming every part left out
        - skips exactly those scenarios when it is declared
    - a group the capabilities rule out
        - still skips when no gap is declared for it
    - a gap declared for a part the harness does provide
        - fails the suite and names the part
    - a gap name that is not a part of the contract
        - is reported as unknown, not as wired into the harness
    - a part the contract counts as provided but a scenario cannot use
        - fails once, saying so, instead of asking for a declaration the check would reject
- `packages/spec/tests/reference-sql-drift.test.js`
    - prisma-fragments compose and reference-schema.postgres.sql is in sync
    - no comment of the reference schema holds a semicolon, which the test harnesses split it on
    - normative constraints are part of the reference schema
    - bundle validity windows and their lookup index are in the reference schema
    - plan-version validity, termination and lookup index are in the reference schema
    - the reference schema makes one subscription per tenant impossible to break

<!-- END proof -->

### SC-COMP-012 — Where one implementation cannot do what another can, the gap is recorded

🟢 Deliberately, rather than widened quietly and discovered by whoever chose the lagging one.

_Source:_ ADR 0007

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/drizzle-adapters.test.js`
    - schema table map
        - table names match the canonical @@map names
        - camelCase column names are preserved (no snake_case mapping)
    - drizzlePersistence()
        - instance db → ready instances; declared capabilities
        - token db → factory specs injecting the token
        - hasher instance + instance db enables provisioning
        - transaction runner passes the drizzle tx through as context
- `packages/adapter-drizzle/tests/every-exported-class-reaches-the-factory.test.js`
    - the persistence factory
        - names enough exports for this check to mean anything
        - ${name} is reachable through drizzlePersistence()
- `packages/adapter-drizzle/tests/integration/persistence-contract.integration.test.js`
    - the database archive says whether it keeps what it holds
        - built from the reference schema alone, it names the triggers it lacks
        - with the migration applied, it keeps what it holds
        - with one of its triggers disabled, it names that one
    - the terms archive says whether it keeps the versions it holds
        - built from the reference schema alone, it names both triggers
        - with the migration applied, nothing
        - with the one against a truncate disabled, that one
    - the confirmation archive says whether it keeps the confirmations it holds
        - without the migration, the triggers it lacks
        - once the migration ran, none
        - with the one against an update or a delete disabled, that one
    - a join says what would let a subscriber joined be given a row
        - names a table whose trigger does not fire, and none where every one does
    - a deletion counts a subscriber's commercial record in the tables the schema has
        - a model the schema does not adopt counts 0, and its table is not asked
    - drizzle-specific schema interop
        - text-declared enum columns round-trip against Postgres enum types
        - the required planVersionId constraint bites through the drizzle write path
- `packages/adapter-prisma/tests/integration/persistence-contract.integration.test.js`
    - the database archive says whether it keeps what it holds
        - built from the reference schema alone, it names the triggers it lacks
        - with the migration applied, it keeps what it holds
        - with one of its triggers disabled, it names that one
    - the terms archive says whether it keeps the versions it holds
        - built from the reference schema alone, it names both triggers
        - with the migration applied, nothing
        - with the one against an update or a delete disabled, that one
    - the confirmation archive says whether it keeps the confirmations it holds
        - built from the reference schema alone, it names both triggers
        - with the migration applied, nothing
        - with the one against a truncate disabled, that one
    - a create the store refuses
        - a marketing projection for a target and locale that has one is refused by code
        - a unique index of the application's own is not reported as a key taken
        - leaves the caller's transaction usable, where a failed insert would abort it
    - an entry added to the catalogue
        - is written where its key is free
        - leaves the one that holds its key as it is, and says so
        - is written once where two starts add it at the same moment
    - canonical schema structure
        - partial unique draft indexes exist
        - one draft per plan lineage is enforced by the database
        - subscriptions require planVersionId
    - a join says what would let a subscriber joined be given a row
        - names a table whose trigger does not fire, and none where every one does
        - names a model the client was generated without, which it would leave rows in
- `packages/nest/tests/an-adapter-without-a-plan-catalogue-can-sell-bundles.test.js`
    - an adapter with bundles but no plan catalogue
        - boots with subscriptionBundles enabled
        - and the module is handed the repository it found
        - an adapter with neither is still refused, by name
        - a plan catalogue still wins where an adapter has one
- `packages/nest/tests/saasicat-persistence.test.js`
    - standard adapters
        - SubscriptionPlanResolver only grants active subscriptions
        - QuotaProvidersUsageSnapshot reuses every quota counter
- `packages/persistence-testing/tests/gaps-are-declared.test.js`
    - a part the harness does not provide
        - the runs report counts at all
        - fails its scenarios when it is not declared, naming the declaration
        - fails the declaration check too, naming every part left out
        - skips exactly those scenarios when it is declared
    - a group the capabilities rule out
        - still skips when no gap is declared for it
    - a gap declared for a part the harness does provide
        - fails the suite and names the part
    - a gap name that is not a part of the contract
        - is reported as unknown, not as wired into the harness
    - a part the contract counts as provided but a scenario cannot use
        - fails once, saying so, instead of asking for a declaration the check would reject
- `packages/persistence-testing/tests/readme-example-declares-its-gaps.test.js`
    - the README usage example
        - is read: it wires ports and seed writers and declares gaps
        - declares exactly the parts its harness leaves out

<!-- END proof -->

### SC-COMP-013 — An installation whose store cannot hold a limit exactly does not start the enforcement

🟢 Enforcing a limit needs a store that can serialise a count and a write. An installation whose
store says it cannot is told at start-up rather than at the moment two customers slip past a
limit.

_Source:_ `docs/reference/options.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/fk-pointers.test.js`
    - finding them
        - every commented relation to Tenant or User
        - prose that merely mentions @relation is not one
        - a relation to something else is left alone
    - enabling them
        - both targets, renamed to the app models
        - naming only the tenant leaves the user relations commented, and says so
        - naming nothing changes nothing
        - the column alignment the fragment chose survives
        - running it twice is a no-op — there is nothing left to uncomment
    - a relation Prisma would refuse is left commented
        - a missing opposite field stops the pointer, and names the line to add
        - the relation NAME is part of the question
        - relationNameOf reads the name, and only a name
        - hasBackRelation matches on type and name together
    - refusing a model that does not exist
        - and listing what the schema does declare
        - a name that does exist passes
        - naming nothing passes
    - against the fragments as shipped
        - every commented FK pointer in them is one this recognises
    - a unique foreign key is recognised as one-to-one
    - the foreign key is read off the relation attribute
    - a singular opposite field counts as the back relation
    - so the pointer is enabled rather than reported as missing
    - and when it IS missing, the suggestion is singular too
    - a model name is data, not part of the pattern
        - a name full of metacharacters matches nothing rather than everything
        - and the same through hasBackRelation directly
        - a field name with an alternation does not match a different field
        - an ordinary name still works, so the escaping did not break matching

<!-- END proof -->

### SC-COMP-022 — A subscription's lock keeps out another holder, not a write that only refers to it

🟢 The shipped stores lock a tenant's subscription (`findByTenantIdLocked`) so that two holders for
the same tenant exclude each other — a limit enforced (`SC-ENTL-007`), an add-on booked or a
checkout offer concluded (`SC-BUN-114`) — and a write of the subscription's own row waits until the
lock is let go. A write on another connection that only refers to the subscription, such as an
add-on booking stored without the lock or a promo code redemption, does not wait for it. A
conclusion that holds the lock and then locks its promo code therefore does not deadlock with a
redemption of the same code that holds the code and then records it against the subscription.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/prisma-adapters.test.js`
    - PrismaSubscriptionRepository
        - findByTenantIdLocked takes the FOR NO KEY UPDATE lock inside the tx

<!-- END proof -->

### SC-COMP-023 — An installation that books add-ons does not start on a store that cannot lock

🔵 _(Superseded on 2026-12-10 by `SC-COMP-024`.)_ An add-on booking is written under a lock on the
tenant's subscription, on a transaction (`SC-BUN-086`). An installation that books add-ons, whose
persistence bundle says it cannot run a transaction or lock a row, is told at start-up — whether or
not it enforces a limit itself — rather than when a booking lands beside a contract that does not
name it.

_Source:_ #339

### SC-COMP-024 — An installation that bills its tenants does not start on a store that cannot lock

🟢 A change of plan or plan version a tenant asks for, the activation at onboarding and an add-on
booking are written under a lock on the tenant's subscription, on a transaction (`SC-BUN-114`). An
installation with tenant billing, whose persistence bundle says it cannot run a transaction or lock
a row, is told so at start-up — whether or not it books add-ons or enforces a limit itself — and the
refusal names what is written under the lock, rather than a change landing beside an add-on its
plan holds whole, or a booking beside a contract that does not name it. Where it stops: an
installation that binds its stores one by one, with no persistence bundle, declares no capabilities,
and is not asked.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/platform-configuration-rules.test.js`
    - an installation with tenant billing, and no add-ons
        - does not start on a store that cannot lock a row, and says a change of plan is written
          under the lock
        - without tenant billing, the refusal says nothing of a change of plan
    - an installation that books add-ons and enforces no limit itself
        - does not start on a store that cannot lock a row
        - nor on one that cannot run a transaction
        - is not refused for its store on one that can do both

<!-- END proof -->

### SC-COMP-025 — The platform reads and writes a tenant's data on the transaction it has open

🟢 An installation that confines each request to its tenant on the connection refuses a query beside
an open transaction, or answers it as if the tenant had nothing: an offer could not be concluded
there at all. So where the platform has a transaction open — one of its own, or the one an
application concludes an offer on —, every read and write of a tenant's data runs on it, and the
persistence port takes it.

Where the absolute stops: a query that runs beside it is named with its reason in the check that
holds this. It asks what belongs to no tenant — the catalogue, its promotions and withdrawals —, or
what has to be committed already — where a subscriber was joined to, whether an address is a
customer, a sign-up not completed —, or it records what outlives a rollback: an attempt at a promo
code, and a return made on an application's transaction. What an application's own store does with
the transaction it is handed is its own; the persistence contract asks it of the reads a conclusion
makes.

_Source:_ uelker70/autohauspro#980

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-contract-ends-with-its-subscription.integration.test.js`
    - a contract ends where its subscription does, whichever end is written last, against PostgreSQL
        - the contract is read and ended on the transaction that holds the lock, and beside it
          nowhere
- `packages/adapter-prisma/tests/integration/a-contract-ends-with-its-subscription.integration.test.js`
    - a contract ends where its subscription does, whichever end is written last, against PostgreSQL
        - the contract is read and ended on the transaction that holds the lock, and beside it
          nowhere
- `packages/nest/tests/a-conclusion-reads-on-its-own-transaction.test.js`
    - an offer concluded where a query beside its transaction is refused
        - the premise: a store refuses a query beside the open transaction, and takes one on it
        - on ${where}, for a tenant without add-ons, reads nothing beside it
        - on ${where}, names an add-on running that the offer does not
        - on ${where}, takes back a tenant whose subscription ended
        - on ${where}, takes back a pilot held past its deletion day, reading it on that transaction
        - on ${where}, leaves a suspension without an end as it is
        - on ${where}, is refused ${what}, and writes nothing
        - on ${where}, is refused as changed where an add-on is ${what} between its checks and its
          lock
        - on ${where}, concludes a sign-up whose subscription begins in \
        - on ${where}, concludes over stores whose reads take no transaction
        - ends the add-on running that the offer includes, once it has committed
        - names the add-on of a subscription begun on the caller’s transaction just before it
        - concluded ${when} on the caller’s transaction, answers the conclusion that stands
    - the account read while a conclusion or a return holds its lock
        - ${what} is read on it, and reads the same as outside
- `packages/nest/tests/a-contract-ends-with-its-subscription.test.js`
    - a contract ends where its subscription does, whichever end is written last
        - the contract is read and ended on the transaction that holds the lock, and beside it
          nowhere
- `packages/nest/tests/a-platform-transaction-reads-on-itself.test.js`
    - a platform transaction reads on itself
        - no query of the platform runs beside a transaction at hand
        - every call listed as beside one on purpose is still there

<!-- END proof -->

### SC-COMP-014 — The example application is kept in step with the platform

🟢 It is what an integrator copies from, and an outdated example teaches the wrong integration to
everyone who reads it.

_Source:_ `docs/explanation/test-coverage.md`

<!-- BEGIN proof -->

_Tested by:_

- `examples/notesapp/tests/a-tenant-hears-before-its-notes-are-deleted.test.mjs`
    - the notes app's notice port
        - tells the tenant's own users the deletion day and where the export is, and says so
        - names what the tenant has to keep itself, with its count, and says nothing of it where
          there is nothing
        - tells nobody of a tenant without users, and says so
- `examples/notesapp/tests/dev-proxy-targets-own-backend.test.mjs`
    - docker-compose declares a default for every port the dev server needs
    - the vite config reads the ports from the file, not from the shell
    - ${variable}: the config fallback equals the compose default
    - .env.example documents the same defaults it tells people to override
- `examples/notesapp/tests/integration/a-deletion-waits-for-a-plan-change-that-is-due.integration.test.mjs`
    - a tenant of the notes app whose plan change waits is due for deletion, on PostgreSQL
        - its change is refused, its account waits and its deletion day is set
        - the operator is shown that change with the reason the contract was refused for
        - on its day the run keeps it, says why, and keeps the hold it found first
        - once the add-on has a price, the month is charged and the next run deletes it
- `examples/notesapp/tests/integration/a-former-customer-pays-through-a-mailed-link.integration.test.mjs`
    - a former customer of the notes app pays through a mailed link, on PostgreSQL
        - is sent the link, pays on the page it leads to, and reads afterwards that it is paid
        - cannot pay on a page the gateway does not hold
- `examples/notesapp/tests/integration/a-returning-customer-is-asked-for-what-was-written-off.integration.test.mjs`
    - a customer of the notes app comes back after its invoice was written off, on PostgreSQL
        - joined as it stands, the invoice is owed again and collected with the card it brought
        - joined with the invoice kept written off, nothing is asked of it, and it is not told why
- `examples/notesapp/tests/integration/a-subscriber-is-reduced-once-nothing-is-left.integration.test.mjs`
    - a former customer of the notes app on PostgreSQL
        - keeps everything to the last moment its payment can be reversed, and the record names the
          last day
        - is reduced at the end of the period: the gateway first, then its contact but the country,
          its payment method and the recipient of its notice
        - keeps its commercial record, and each document the address it was delivered to
        - says in its record what was forgotten, in numbers, and the next run finds nothing to do
- `examples/notesapp/tests/integration/a-tenant-comes-back-before-its-deletion-day.integration.test.mjs`
    - a tenant of the notes app comes back before its deletion day, on PostgreSQL
        - its trial ended, it comes back on STARTER, and the end of the new subscription has a day
          of its own
- `examples/notesapp/tests/integration/a-tenants-erasure-leaves-its-subscribers-record.integration.test.mjs`
    - the notes app's eraser on PostgreSQL
        - takes the tenant's own rows and leaves the subscriber's commercial record whole, and what
          the platform keeps of the tenant
        - erasing the tenant again is done, and changes nothing
- `examples/notesapp/tests/integration/an-invoice-nobody-will-pay-is-written-off.integration.test.mjs`
    - an invoice of a former notes app customer written off on PostgreSQL
        - keeps the subscriber while the invoice is owed
        - is written off with its reason on the installation’s day, and the invoice stays as it was
          issued
        - is refused a second time, as an invoice that owes nothing
        - lets the next run reduce the subscriber, which keeps the entry and its reason
- `examples/notesapp/tests/integration/an-operator-deletes-a-tenant-from-the-command-line.integration.test.mjs`
    - the operator of the notes app at its command line, on PostgreSQL
        - deletes a tenant before its day: shown first, then with the code, and never without it
        - resumes it where a run halted it over a lost invoice: shown first, then with the loss
          accepted
        - the next run erases the tenant the operator deleted, though its day is two weeks off
- `examples/notesapp/tests/integration/the-operator-sees-a-subscription-without-a-contract.integration.test.mjs`
    - the operator of the notes app sees who nobody charges, on PostgreSQL
        - the manifest announces it, and the operator is shown the one without a contract
        - a tenant is refused, for its own subscription too
        - once the application writes the contract, it is charged and shown no longer
- `examples/notesapp/tests/notesapp-smoke.test.mjs`
    - notesapp platform wiring (smoke)
        - static entitlement resolves the STARTER plan for every tenant
- `examples/notesapp/tests/the-demo-guard-names-its-caller.test.mjs`
    - the demo guard
        - names a tenant's user under `id`, where the platform reads who acted
        - names the admin app’s caller as the SuperAdmin the seed gives a second factor
- `examples/notesapp/tests/the-notes-app-charges-what-its-catalogue-quotes.test.mjs`
    - the notes app's contract, beside its public catalogue
        - writes each add-on's line at the price the catalogue names beside the plan
        - takes a plan's override, not the add-on's own price, where the seed sets one
        - refuses a booking the catalogue names no price for, rather than writing 0
- `examples/notesapp/tests/the-notes-app-cli-marks-its-installation.test.mjs`
    - the notes app's command line
        - offers the installation, the deletion of a tenant, the join of subscribers and the doctor
          — and no other command
        - joins subscribers keeping an invoice written off, as often as the option is given
        - says it is an operator command line, which the application does not
        - runs the platform's checks in the doctor, the installation's mark among them
    - the notes app's operators
        - finds the seeded SuperAdmin by its e-mail, under the id its second factor is kept by
        - knows nobody under an e-mail no SuperAdmin has
        - says an operator is gone, and since when, rather than leaving it out
        - holds the role the row names, and no other
        - refuses a row whose role is no platform role, rather than guessing one
        - refuses a tenant's users with a sentence, since the notes CLI has no user commands
    - the seeded SuperAdmin the command line acts as
        - keeps the operator and its second factor under one id, also for a row seeded under another
        - stores the second factor sealed with the installation key, as the platform opens it
        - keeps a second factor the key opens, so an authenticator set up once keeps working
        - replaces a second factor the key cannot open, which checks no code
- `examples/notesapp/tests/the-notes-app-decides-what-a-trial-becomes.test.mjs`
    - a trial of the notes app that ran out
        - is converted for a tenant with a payment method, and ended for one without
        - one ${what} is neither converted nor ended
        - one that cannot be converted is logged with its tenant, and holds up no other
        - waits while the application is locked for maintenance
    - the application runs the job every hour, over the services of the platform
- `examples/notesapp/tests/the-notes-app-erases-one-tenant.test.mjs`
    - the notes app's eraser
        - is named with a stable key
        - refuses what does not name exactly one tenant before it asks the database anything
        - counts the tenant's notes, users and audit entries, and no other tenant's
        - erases the tenant's audit entries, then its row, in one transaction and for it alone
        - erasing a tenant already gone is done, and erases nothing of another
    - the notes app's report of what a tenant keeps
        - is nothing: the notes app holds nothing a tenant has to keep for obligations of its own
- `examples/notesapp/tests/the-notes-app-issues-invoices.test.mjs`
    - the notes app's contract freeze source
        - names the version the subscription is bound to, by its plan
        - names no version for a tenant without a subscription
        - prices each active booking in its own rhythm, at the price its plan pays
        - books nothing for a tenant without a subscription
        - refuses a booking whose version cannot be found, rather than leaving it out
    - the notes app's invoice mail
        - writes the invoice, its subscriber, its file and its size — not the file, not the address
        - writes a contract's confirmation with each file it attaches
        - names a test invoice and a test confirmation as tests, and a live one as neither
        - writes a notice about collecting an invoice by its kind and invoice
    - the notes app's payment link
        - is logged by its number and its last day, and never by its address
        - is written as its message where an outbox is named, and the log does not say more
    - the notes app with invoices on
        - passes the start checks of invoicing and composes the invoice run
- `examples/notesapp/tests/the-notes-app-makes-a-scheduled-plan-change.test.mjs`
    - the plan changes the notes app names due
        - one is due from its very moment, with the version and the moment it was shown at
        - one of a cancelled subscription is named with the cancellation, which the platform weighs
        - none is due ${what}
    - the job of the notes app that has them made
        - asks the platform, and waits while the application is locked for maintenance
        - runs every hour, over the platform’s run and the changes the notes app names
- `examples/notesapp/tests/the-payment-return-page-says-what-a-link-came-to.test.mjs`
    - the payment return page
        - says something of its own for every state
        - says that an invoice is paid only where it is
        - sends whoever opens it with ${JSON.stringify(state)} to the link in the mail
- `examples/notesapp/tests/the-seed-activates-its-subscriptions.test.mjs`
    - the seed's activation of a subscription
        - books the add-ons in the window, freezes the contract from its start, then charges
        - leaves a tenant that has a contract alone, so a second run activates nothing
        - ends the add-ons and the contract of a cancelled subscription where it lands
        - refuses a subscription without a billing period, and books and freezes nothing
    - the seed's start of the platform
        - hands the seed the platform's own add-on booking, contract freeze, contracts and charges
- `examples/notesapp/tests/the-tenants-export-is-what-the-app-keeps.test.mjs`
    - the notes app's export of a tenant
        - is the tenant, its users and its notes as one JSON file named after it
        - reads for the tenant it is asked for and no other
- `tests/the-example-sends-the-role-its-guards-require.test.js`
    - the notesapp clients present a role the platform accepts
        - the guard still names roles
        - ${label} assigns the role header
        - ${label} assigns a role the guard accepts
- `tests/tutorials-match-the-example.test.js`
    - the tutorials print what the example actually contains
        - the sweep finds the tutorials and their claims
        - every annotated block appears in the file it names
        - every saasicat command a tutorial gives exists
    - a saasicat command this repository names exists
        - the sweep reads the commands and finds the places that name them
        - every command named in a page, a README, a changeset or a source exists
        - a dispatcher in a shape the test cannot read fails instead of losing a command
        - a command that does not exist is found, however it is written
        - a command that exists, and a name that is no command, are left alone

<!-- END proof -->

### SC-COMP-015 — A public interface is changed only after its consumers have been checked

🟢 Reusable components, exported types, configuration formats and extension points reach real
applications. Additive is preferred; a break is intentional and reflected in the release notes.

_Source:_ internal engineering guidelines

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/saasicat-module-escape-hatches.test.js`
    - root entry incremental migration
        - root SaaSiCatModule composes the same root-entry module classes

<!-- END proof -->

### SC-COMP-016 — What the schema check calls not adopted, the persistence bundle can be told

🟢 An application that leaves canonical models out of its schema names them to the persistence
bundle, `notAdopted`, in the words the schema check prints, and the bundle leaves out what needs
them. A start then goes ahead without those features, or is refused naming what is missing, rather
than a request failing on a table that is not there. The schema check hands over the list for the
models the bundle can do without; a model it cannot do without is refused with the ones it can, and
the application brings its own adapter for it.

_Source:_ #351

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/a-schema-without-super-admins-wires-the-rest.test.js`
    - the persistence bundle given a client without the SuperAdmin delegates
        - takes it without a cast once both models are named as not adopted
        - refuses it while a model it lacks is not named, since a member would use it
- `packages/cli/tests/schema-check-report.test.js`
    - the check never prints two answers to one question
        - a model the persistence bundle can leave out is handed over as the option to pass
- `packages/nest/tests/a-sign-up-activates-on-a-confirmed-payment-method.test.js`
    - self-registration beside checkout offers
        - does not start where the promo code of an offer cannot be held, and says what to wire
        - starts without the promo module, where no offer carries a code to hold

<!-- END proof -->

### SC-COMP-017 — An adapter asks only for the tables it uses

🟢 An application that keeps its SuperAdmins in its own user table leaves the SuperAdmin fragment
out, and its client has no delegate for it. Every shipped adapter that does not touch those tables
takes such a client as it is, without a cast that would switch off the type check where a renamed
column should be caught.

_Source:_ #351

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/a-schema-without-super-admins-wires-the-rest.test.js`
    - a client from a schema without the SuperAdmin fragment
        - is taken by every adapter that does not touch those tables, without a cast
        - the check sees a client that lacks what an adapter does use
    - a client whose audit write is typed by its own schema
        - is taken by both audit adapters, which only read
        - the check sees the write where an adapter still asks for it

<!-- END proof -->

### SC-COMP-018 — An installation bounds how many platform transactions hold a connection at once

🟢 The shipped persistence bundles take a bound; transactions beyond it wait, in the order they
arrived, before they open, so connections stay free for the reads a transaction waits on. Unset,
nothing is bounded. The bound counts what the platform runs through its transaction runner: a
data-access call made without a transaction opens its own for that call alone, and is not counted.
With Prisma, how long a transaction may run and how long it waits for a connection are set in the
same place.

_Source:_ #353

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/transactions-wait-their-turn.test.js`
    - a concurrency gate
        - admits no more than its limit at once, and the rest in arrival order
        - gives the place back when the work fails
        - refuses a limit of ${limit}
- `tests/a-runner-bounds-its-transactions.test.js`
    - the transaction runners
        - ${name} holds at most maxConcurrent transactions open
        - ${name}: every runner on one pool shares its bound, a copy of the options too
        - ${name}: two pools keep a bound each, whatever options object they share
        - ${name}: a second, different bound for one pool is refused
        - ${name} without a bound opens as many as are asked for
        - Prisma's limits are handed over where they were set, and only those

<!-- END proof -->

### SC-COMP-019 — Under row-level security, the Prisma bundle lifts it for cross-tenant work

🟢 🔒 An installation with tenant policies on the platform's tables that asks the Prisma persistence
bundle for it has every statement the platform runs inside its bypass see across tenants — a read, a
write, a raw statement, a transaction the platform opens — through a setting its policies read, and
no statement outside the bypass does: the setting lasts one transaction. A statement that enters the
bypass inside a transaction opened outside it is refused rather than run under the tenant's policy.
The Drizzle bundle does not lift a policy; there an installation binds an `RlsBypassPort` of its own.

_Source:_ #345

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/integration/rls-bypass.integration.test.js`
    - the bundle lifts a forced tenant policy inside the bypass, and only there
        - the port the platform calls is the one the adapters answer to
        - outside the bypass the policy hides every row: the probe is subject to it
        - a read inside the bypass sees every tenant
        - a raw statement inside the bypass sees every tenant
        - a shipped repository's write inside the bypass reaches every tenant
        - a transaction the runner opens inside the bypass reads and writes every tenant
        - a transaction a repository opens on the client itself is lifted, and stays one transaction
        - a statement on the client from inside a lifted transaction is lifted on its own
        - a statement on the client from inside a transaction opened outside the bypass is lifted,
          not refused
        - a batch inside the bypass carries the setting and answers with its own results
        - a lifted statement in a batch opened on another client is refused, not run unlifted
        - a batch inside the bypass stays one transaction: a failure rolls back what it wrote
        - the setting ends with its transaction: the next statement on the same connection is
          filtered again
        - entering the bypass inside a transaction opened outside it is refused, and nothing is
          written
    - under a forced tenant policy the application converts a trial without a request of its tenant
        - outside the bypass the policy hides every subscription
        - the trial is converted, and the subscription, contract, add-ons and account of another
          tenant stay as they were
- `packages/adapter-prisma/tests/prisma-adapters.test.js`
    - prismaPersistence()
        - rlsIntegration binds the port its adapters answer to, on one extended client
- `packages/adapter-prisma/tests/the-bypass-holds-for-a-query-handed-back.test.js`
    - a query handed back unawaited runs inside the bypass
    - the bypass has ended once its work has
- `packages/adapter-prisma/tests/the-bypass-lifts-each-statement.test.js`
    - a statement on the client
        - runs as it is outside the bypass
        - runs in one batch with the setting inside the bypass
        - is extended once per client, however often asked
    - an interactive transaction on the lifted client
        - opened by the platform's runner inside the bypass takes the setting, and its statements
          run on it
        - opened by a repository on its own inside the bypass takes the setting, and its statements
          run on it
        - a statement on the client itself from inside it goes out in a batch of its own
        - opened outside the bypass refuses a statement of it that enters the bypass
    - a batch
        - opened on the lifted client inside the bypass carries the setting at its head, and its
          statements run in it
        - opened on another client refuses a lifted statement inside the bypass
    - a client that does not say where a statement runs
        - is refused inside the bypass rather than guessed at

<!-- END proof -->

### SC-COMP-020 — Every shipped adapter takes the client Prisma generates from the shipped fragments

🟢 The fragments declare enum columns and `Json` columns, and a client Prisma generates from them
asks for that enum's members and for its own JSON input there. Every shipped adapter that takes a
client takes such a client as it is, so an integrator who wires one by hand needs no cast — a cast
would switch off the type check exactly where a renamed column or a new enum member should be
caught.

_Source:_ #351 · uelker70/autohauspro#541

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/a-generated-client-wires-every-adapter.test.js`
    - a client Prisma generates from the shipped fragments
        - there are adapters to wire
        - is taken by every shipped adapter, and by both client shapes, without a cast
        - compares every adapter with it, except the ones named for taking anything
        - accepts in a JSON column whatever the generated client accepts there
        - the check sees an enum member the generated client does not have

<!-- END proof -->

### SC-COMP-021 — The schema check names apart what an application serving tenants cannot run without

🟢 Where a schema lacks a model that a start with `tenantBilling` on needs a place for,
`saasicat schema check` names it in a section of its own, with the start rule that refuses such a
start, and not among the models an application may leave out. Beside the model it names every other
option that rule answers to, such as `adminResources` for a tenant's holds, and the option the rule
accepts in its place where it accepts one. The `notAdopted` line `SC-COMP-016` hands over does not
offer it; where the bundle could still leave it out, the check names that condition beside it.
`--serves-tenants` says `tenantBilling` is on, and with it such a model missing fails the check.
The models, their options and the options accepted in their place are held to the start rules of
both shipped bundles.

Where the absolute stops: the check reads only the schema. The switch does not cover an application
with only another of those options on, and with the switch a model whose records the application
keeps through the option the rule accepts in its place fails the check all the same.

_Source:_ #512

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/schema-check-report.test.js`
    - the models a start serving tenants needs
        - missing, are named apart with the rule that refuses the start, and not as a decision
        - missing, name beside tenantBilling every other option that needs them
        - missing, name the option the start takes in their place, where it takes one
        - beside models the bundle can do without, are kept out of the line to pass on
        - all present, with only models the bundle can do without missing, have no section
        - with everything adopted, neither section is printed
    - --serves-tenants
        - fails the check on a missing model a start serving tenants needs, naming it
        - says it cannot see a record kept through the option a line names
        - without it, the same schema passes
        - with everything a start serving tenants needs, passes
        - given a value, is refused rather than read as off
- `tests/what-serving-tenants-needs-is-read-off-the-start.test.js`
    - what a start serving tenants needs of the shipped bundles
        - each bundle, whole, starts with tenantBilling on and with no option on
        - is every member whose absence refuses a start with tenantBilling on, each by the rule core
          names
        - names for each other option exactly the members a start with only that option on is
          refused without
        - names for each entry the options its rule answers to, read off the rule's condition
        - takes the option an entry names in place of its member
        - holds an optional model exactly where leaving it out refuses a start with tenantBilling on

<!-- END proof -->
