---
title: Plans and their versions
---

A plan is the thing a customer chooses; a version of it is the offer they actually bought. Almost
every requirement here exists to protect one promise: what a customer was sold does not change
underneath them. That is why a published version freezes once it applies, why a version somebody is
bound to cannot be edited, and why nothing published is ever deleted.

### SC-PLAN-001 — A plan is an identity; a version carries what it costs and includes

🟢 The name a customer recognises stays the same across price changes. What they pay and what they
get belongs to the version they bought.

_Source:_ `docs/explanation/concepts.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plan-helpers.test.js`
    - findPlan returns a plan for a known ID
    - findPlan returns undefined for an unknown ID
    - getPlanOrThrow throws a typed error for an unknown ID
    - getMarketedPlans excludes marketed: false
    - getMarketedPlans treats undefined as marketed=true
    - getPlanPriceNet MONTHLY for a marketed plan
    - getPlanPriceNet YEARLY for a marketed plan
    - getPlanPriceNet for an unknown plan → null
    - getPlanPriceNet for ENTERPRISE (marketed: false) → null
    - getPlanPriceGross MONTHLY = net * 1.19
    - getPlanPriceGross with override vatRate
    - getPlanPriceGross refuses a rate that is not a percentage, with the contract code
    - getPlanPriceGross for ENTERPRISE → null
    - getPlanQuota returns a concrete value
    - getPlanQuota returns -1 for unlimited ENTERPRISE quotas
    - getPlanQuota for an unknown plan/key → undefined
    - isFeatureInPlan: true when the feature is directly in the plan
    - isFeatureInPlan: false when the feature is not in the plan
    - isFeatureInPlan: false for an unknown plan
    - getActiveFeatureKeys excludes plannedOnly
    - isFeaturePlannedOnly: true for a declared plannedOnly key
    - isFeaturePlannedOnly: false for a declared production key
    - isFeaturePlannedOnly: false for an unknown key (conservative)
- `packages/nest/tests/plans-service.test.js`
    - PlansService — root operations
        - createPlan + listPlans + getPlan happy path
        - createPlan: duplicate planKey → UnprocessableEntity
        - createPlan: a plan key is taken once for the installation
        - updatePlan changes label + sortOrder
        - updatePlan: NotFound for unknown ID
        - softDeletePlan without versions sets deletedAt + disappears from list
        - softDeletePlan idempotent (second call without throw)
        - softDeletePlan: NotFound for unknown ID
        - softDeletePlan: live version → 422 PLAN_HAS_PUBLISHED_VERSIONS
        - softDeletePlan: superseded version (no live anymore) → 422 PLAN_HAS_PUBLISHED_VERSIONS
        - softDeletePlan: only draft (nothing published) → allowed
        - hardDeletePlan: without versions → plan is gone from list
        - hardDeletePlan: with draft → 422 PLAN_HAS_DRAFTS
        - hardDeletePlan: with published version → 422 PLAN_HAS_PUBLISHED_VERSIONS
        - hardDeletePlan: NotFound for unknown ID
        - listPlans returns every plan of the installation
        - listPlans onlyPublished: only plans with a live version
        - listPlans onlyPublished: superseded version does not count as live

<!-- END proof -->

### SC-PLAN-002 — A plan has at most one unpublished draft at a time

🟢 An operator finishes what they started — publishing or discarding the open draft — before opening
another. Two half-written offers for one plan are a state nobody can explain to a colleague.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plan-versions-service.test.js`
    - PlanVersionsService — Lifecycle
        - createPlanDraft + listPlanVersions returns v1 with publishedAt=null
        - createPlanDraft for a retired plan is refused as a plan that is not there
        - a draft left over from before its plan was retired is not published
        - createPlanDraft: second draft → UnprocessableEntity (max 1 draft)
        - createPlanDraft: unknown plan → NotFound
        - updatePlanDraft: changes features + quotas
        - createPlanDraft: bundles default to [] when not provided
        - createPlanDraft + updatePlanDraft: bundles are persisted
        - updatePlanDraft: published version → UnprocessableEntity
        - publishPlanVersion: first version → publishedAt + nonRegressive=true
        - publishPlanVersion: price 0.00 → 422 PLAN_VERSION_ZERO_PRICE (seed placeholder protection)
        - publishPlanVersion: second version sets previous to supersededAt
        - publishPlanVersion: validFrom must be strictly after predecessor → 422
        - publishPlanVersion: without validFrom → 422 PLAN_VERSION_VALID_FROM_REQUIRED
        - publishPlanVersion: regressive version (feature removed) → 422 without forceRegressive
        - publishPlanVersion: forceRegressive lets regressive version through
        - publishPlanVersion: lowering an installation's own quota → 422
        - publishPlanVersion: raising an installation's own quota publishes
        - publishPlanVersion: forceRegressive lets an own quota's cut through
        - ${method}: a version that is gone is refused in the words of its code
        - getPlanVersion: NotFound for unknown ID
        - discardPlanDraft: draft → removed, listPlanVersions returns empty list
        - discardPlanDraft: published version → 422 PLAN_VERSION_ALREADY_PUBLISHED
        - discardPlanDraft: NotFound for unknown ID
        - publishPlanVersion: gapless when predecessor has validUntil — successor must start the
          next day
        - terminatePlanVersion: live version gets endsAt set
        - terminatePlanVersion: idempotent — second call overwrites
        - terminatePlanVersion: date in the past → 422 PLAN_TERMINATE_DATE_NOT_FUTURE
        - terminatePlanVersion: draft (publishedAt=null) → 422 PLAN_VERSION_NOT_PUBLISHED
        - terminatePlanVersion: superseded version → 422 PLAN_VERSION_SUPERSEDED
        - terminatePlanVersion: NotFound for unknown ID
        - publishPlanVersion: gapless check not active when predecessor has no validUntil (auto
          succession)
- `packages/nest/tests/version-publish.test.js`
    - assertDraftPublishable
        - accepts a fresh draft
        - null draft → NOT_FOUND
        - published draft → ALREADY_PUBLISHED
        - draft without baseVersionId → NO_BASE_VERSION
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

<!-- END proof -->

### SC-PLAN-003 — A plan has at most one live version at a time

🟢 Publishing a successor retires its predecessor in the same act, so there is never a moment in
which two versions of one plan are both current and a purchase could land on either.

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plan-versions-service.test.js`
    - PlanVersionsService — Lifecycle
        - createPlanDraft + listPlanVersions returns v1 with publishedAt=null
        - createPlanDraft for a retired plan is refused as a plan that is not there
        - a draft left over from before its plan was retired is not published
        - createPlanDraft: second draft → UnprocessableEntity (max 1 draft)
        - createPlanDraft: unknown plan → NotFound
        - updatePlanDraft: changes features + quotas
        - createPlanDraft: bundles default to [] when not provided
        - createPlanDraft + updatePlanDraft: bundles are persisted
        - updatePlanDraft: published version → UnprocessableEntity
        - publishPlanVersion: first version → publishedAt + nonRegressive=true
        - publishPlanVersion: price 0.00 → 422 PLAN_VERSION_ZERO_PRICE (seed placeholder protection)
        - publishPlanVersion: second version sets previous to supersededAt
        - publishPlanVersion: validFrom must be strictly after predecessor → 422
        - publishPlanVersion: without validFrom → 422 PLAN_VERSION_VALID_FROM_REQUIRED
        - publishPlanVersion: regressive version (feature removed) → 422 without forceRegressive
        - publishPlanVersion: forceRegressive lets regressive version through
        - publishPlanVersion: lowering an installation's own quota → 422
        - publishPlanVersion: raising an installation's own quota publishes
        - publishPlanVersion: forceRegressive lets an own quota's cut through
        - ${method}: a version that is gone is refused in the words of its code
        - getPlanVersion: NotFound for unknown ID
        - discardPlanDraft: draft → removed, listPlanVersions returns empty list
        - discardPlanDraft: published version → 422 PLAN_VERSION_ALREADY_PUBLISHED
        - discardPlanDraft: NotFound for unknown ID
        - publishPlanVersion: gapless when predecessor has validUntil — successor must start the
          next day
        - terminatePlanVersion: live version gets endsAt set
        - terminatePlanVersion: idempotent — second call overwrites
        - terminatePlanVersion: date in the past → 422 PLAN_TERMINATE_DATE_NOT_FUTURE
        - terminatePlanVersion: draft (publishedAt=null) → 422 PLAN_VERSION_NOT_PUBLISHED
        - terminatePlanVersion: superseded version → 422 PLAN_VERSION_SUPERSEDED
        - terminatePlanVersion: NotFound for unknown ID
        - publishPlanVersion: gapless check not active when predecessor has no validUntil (auto
          succession)

<!-- END proof -->

### SC-PLAN-004 — A published version is never deleted

🟢 A customer bound to a retired version keeps being served and billed by it. That is the whole
reason versions exist, and it is why removing one is not an option even when it is old. Discarding
is refused the moment a version is published — unlike rewriting it, which SC-PLAN-005 leaves open
in one narrow case.

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-catalogue-remembers-its-versions.integration.test.js`
    - discarding a draft
        - a published version is refused — it is what somebody may have booked
- `packages/nest/tests/a-version-somebody-published-first-is-refused-by-code.test.js`
    - the operator who discards a draft somebody just published
        - is told the plan version is already published
        - is told the add-on version is already published

<!-- END proof -->

### SC-PLAN-005 — A version somebody has already bought cannot be edited

🟢 💰 Only a draft can be changed, or a published version that is the newest of its line, has nobody
on it, and does not start until some day in the future.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/version-editability.test.js`
    - isVersionEditable
        - drafts remain editable
        - published-but-future is only editable when latest-in-chain without a subscription
        - subscriptionCount undefined blocks fail-closed
        - referenced versions remain frozen
        - non-latest, superseded and already-active versions remain frozen
- `packages/nest/tests/an-operator-counts-past-the-tenant-policy.test.js`
    - a plan version subscribers are on, behind a tenant policy
        - stays locked against editing
        - is listed with the subscribers the policy hides from the request
- `packages/nest/tests/plan-versions-service.test.js`
    - PlanVersionsService — Lifecycle
        - createPlanDraft + listPlanVersions returns v1 with publishedAt=null
        - createPlanDraft for a retired plan is refused as a plan that is not there
        - a draft left over from before its plan was retired is not published
        - createPlanDraft: second draft → UnprocessableEntity (max 1 draft)
        - createPlanDraft: unknown plan → NotFound
        - updatePlanDraft: changes features + quotas
        - createPlanDraft: bundles default to [] when not provided
        - createPlanDraft + updatePlanDraft: bundles are persisted
        - updatePlanDraft: published version → UnprocessableEntity
        - publishPlanVersion: first version → publishedAt + nonRegressive=true
        - publishPlanVersion: price 0.00 → 422 PLAN_VERSION_ZERO_PRICE (seed placeholder protection)
        - publishPlanVersion: second version sets previous to supersededAt
        - publishPlanVersion: validFrom must be strictly after predecessor → 422
        - publishPlanVersion: without validFrom → 422 PLAN_VERSION_VALID_FROM_REQUIRED
        - publishPlanVersion: regressive version (feature removed) → 422 without forceRegressive
        - publishPlanVersion: forceRegressive lets regressive version through
        - publishPlanVersion: lowering an installation's own quota → 422
        - publishPlanVersion: raising an installation's own quota publishes
        - publishPlanVersion: forceRegressive lets an own quota's cut through
        - ${method}: a version that is gone is refused in the words of its code
        - getPlanVersion: NotFound for unknown ID
        - discardPlanDraft: draft → removed, listPlanVersions returns empty list
        - discardPlanDraft: published version → 422 PLAN_VERSION_ALREADY_PUBLISHED
        - discardPlanDraft: NotFound for unknown ID
        - publishPlanVersion: gapless when predecessor has validUntil — successor must start the
          next day
        - terminatePlanVersion: live version gets endsAt set
        - terminatePlanVersion: idempotent — second call overwrites
        - terminatePlanVersion: date in the past → 422 PLAN_TERMINATE_DATE_NOT_FUTURE
        - terminatePlanVersion: draft (publishedAt=null) → 422 PLAN_VERSION_NOT_PUBLISHED
        - terminatePlanVersion: superseded version → 422 PLAN_VERSION_SUPERSEDED
        - terminatePlanVersion: NotFound for unknown ID
        - publishPlanVersion: gapless check not active when predecessor has no validUntil (auto
          succession)

<!-- END proof -->

### SC-PLAN-006 — Where it cannot be established that nobody is on a version, it stays frozen

🟢 The uncertain case is treated as the dangerous one, so a version is never opened for editing on
the assumption that it is unsold.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/version-editability.test.js`
    - isVersionEditable
        - drafts remain editable
        - published-but-future is only editable when latest-in-chain without a subscription
        - subscriptionCount undefined blocks fail-closed
        - referenced versions remain frozen
        - non-latest, superseded and already-active versions remain frozen
- `packages/nest/tests/plan-versions-service.test.js`
    - PlanVersionsService — published-but-future editing (Pack 2c)
        - updatePlanDraft allows published-but-future version (latest, 0 subs)
        - updatePlanDraft blocks published-but-future version with subscription
        - updatePlanDraft blocks published version that is not latest-in-chain
        - the window of a version that is published and not on sale yet › is not moved ${what}, and
          nothing is stored
        - the window of a version that is published and not on sale yet › takes an end after its
          first day
        - the window of a version that is published and not on sale yet › is sent back as it stands
          with another price
        - the window of a version that is published and not on sale yet › that an earlier write left
          with a gap keeps neither a price nor the right day from being stored
        - the window of a version that is published and not on sale yet › that an earlier write left
          with a gap takes an end, and is not asked about its start
        - the window of a version that is published and not on sale yet › of a first version › moves
          to ${when}, since nothing ends the day before it
        - the window of a version that is published and not on sale yet › of a first version › does
          not move to ${when}: nobody confirmed that sale
        - the window of a version that is published and not on sale yet › of a draft is judged when
          it is published, not before
        - listPlanVersions annotates isLatestInChain + subscriptionCount on the latest version
        - updatePlanDraft fail-closed without SubscriptionRepository

<!-- END proof -->

### SC-PLAN-007 — Publishing says what changed

🟡 _(Decided, not yet delivered.)_ A version is published with a note describing the change, and an
empty note is refused, because the note is what an operator reads a year later when a customer asks
why their price moved. The administration asks for it wherever it publishes a plan version: in the
review, in the dialog on the page of a plan, and for several versions at once. The publish interface
of the server does not yet, so a version published there with none publishes.

_Source:_ current practice

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/version-publish.test.js`
    - assertChangeNote
        - accepts a non-empty note (trimmed)
        - rejects an empty note
        - rejects null/undefined
        - rejects whitespace-only
- `packages/ui-vue/tests/component/publishing-a-plan-takes-what-is-stored.test.ts`
    - the dialog on the page of a plan
        - is not confirmed without a change note: %s
    - the review of a version
        - does not publish without a change note: %s
- `packages/ui-vue/tests/use-bulk-publish.test.js`
    - useBulkPublish.run — parallel publishes
        - the note is stored on each draft before that draft is published

<!-- END proof -->

### SC-PLAN-008 — A price of exactly zero has to be meant

🟢 💰 Publishing a plan version priced at zero is refused unless the operator says explicitly that it
is deliberate. An accidental batch publish at 0.00 once set every tariff to free.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/catalog-publish-controller.test.js`
    - PlanVersions.publish passes allowZeroPrice through to the service (#63)
    - PlanVersions.publish: allowZeroPrice stays undefined without the DTO flag
    - BundleVersions.publish passes allowZeroPrice through to the service (#63)
    - BundleVersions.publish: allowZeroPrice stays undefined without the DTO flag

<!-- END proof -->

### SC-PLAN-009 — Publishing something that takes away has to be confirmed

🟢 A version that removes a feature, raises a price or lowers one of the three quotas SC-PLAN-025
names is a change existing customers feel. It publishes only on an explicit confirmation, so it is
never the outcome of a mis-click.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/version-diff.test.js`
    - classifyPlanDiff — identical versions → no changes, nonRegressive=true
    - classifyPlanDiff — price increase → REGRESSION
    - classifyPlanDiff — price decrease → IMPROVEMENT
    - classifyPlanDiff — feature removed → REGRESSION
    - classifyPlanDiff — feature added → IMPROVEMENT
    - classifyPlanDiff — mixed: 1 improvement + 1 regression → nonRegressive=false
    - classifyPlanDiff — Decimal-like object with toNumber() accepted
    - classifyPlanDiff — quotas
        - a version with no quotas at all → no quota changes
        - limit increase → IMPROVEMENT, nonRegressive=true
        - limit decrease → REGRESSION, nonRegressive=false
        - an installation's own quota lowered → REGRESSION
        - an installation's own quota raised → IMPROVEMENT
        - a quota the successor drops counts as 0 → REGRESSION
        - a quota the successor adds counts from 0 → IMPROVEMENT
        - unlimited replaced by a finite number → REGRESSION
        - a key that names something on Object.prototype is still read as a quota
        - and dropping one is a regression like any other
        - a value written as a string is read as the number it is
        - the same allowance written twice is not a change
        - "-1" is unlimited, and losing it is a regression
        - a value nothing can read is not evidence of an improvement
        - and it reaches the record as what it was, not as nothing
        - every change survives the round trip through a JSON column
        - a number too large to be one is a regression, not the best offer ever
        - a finite number replaced by unlimited → IMPROVEMENT
- `packages/nest/tests/version-publish.test.js`
    - assertDraftPublishable
        - accepts a fresh draft
        - null draft → NOT_FOUND
        - published draft → ALREADY_PUBLISHED
        - draft without baseVersionId → NO_BASE_VERSION

<!-- END proof -->

### SC-PLAN-010 — One regressive change makes the whole version regressive

🟢 A version that improves nine things and lowers one is treated as a change customers feel, because
one of them will.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/version-diff.test.js`
    - classifyPlanDiff — identical versions → no changes, nonRegressive=true
    - classifyPlanDiff — price increase → REGRESSION
    - classifyPlanDiff — price decrease → IMPROVEMENT
    - classifyPlanDiff — feature removed → REGRESSION
    - classifyPlanDiff — feature added → IMPROVEMENT
    - classifyPlanDiff — mixed: 1 improvement + 1 regression → nonRegressive=false
    - classifyPlanDiff — Decimal-like object with toNumber() accepted
    - classifyPlanDiff — quotas
        - a version with no quotas at all → no quota changes
        - limit increase → IMPROVEMENT, nonRegressive=true
        - limit decrease → REGRESSION, nonRegressive=false
        - an installation's own quota lowered → REGRESSION
        - an installation's own quota raised → IMPROVEMENT
        - a quota the successor drops counts as 0 → REGRESSION
        - a quota the successor adds counts from 0 → IMPROVEMENT
        - unlimited replaced by a finite number → REGRESSION
        - a key that names something on Object.prototype is still read as a quota
        - and dropping one is a regression like any other
        - a value written as a string is read as the number it is
        - the same allowance written twice is not a change
        - "-1" is unlimited, and losing it is a regression
        - a value nothing can read is not evidence of an improvement
        - and it reaches the record as what it was, not as nothing
        - every change survives the round trip through a JSON column
        - a number too large to be one is a regression, not the best offer ever
        - a finite number replaced by unlimited → IMPROVEMENT

<!-- END proof -->

### SC-PLAN-025 — Every quota a version carries counts as a limit that can be lowered

🟢 Not only the three keys the platform once knew by name: which quotas exist is the installation's
decision, and one of its own being lowered is the same event to the customer it belongs to.
Add-on versions are compared the same way.

_Source:_ current practice

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-quota-is-read-one-way.test.js`
    - a quota is read the same way everywhere
        - a number is itself
        - a number written as a string is that number
        - anything that is not a finite number reads as nothing
        - and so does a number too large to be one
        - a record reads what it can and keeps the rest as uncountable
        - a declared quota stays declared, whatever it says
        - and what it reads survives a round trip through a JSON column
        - and anything that is not a record reads as an empty one
        - a key inherited from the prototype is not a quota
- `packages/nest/tests/a-quota-arrives-as-a-number.test.js`
    - a quota arrives as a number or it does not arrive
        - integers are accepted, and so is -1 for unlimited
        - an empty record is accepted — a version may carry no quota at all
        - a numeric string is refused, and the message names the key
        - "-1" is refused too — it is the value that would lock a tenant out
        - a fraction, a negative below -1, null and a nested object are refused
        - an array is not a quota record
        - the update DTO holds the same line, and leaving quotas out is still allowed
        - an add-on version is held to it as well — it is the same comparison
- `packages/nest/tests/plan-versions-service.test.js`
    - PlanVersionsService — Lifecycle
        - publishPlanVersion: lowering an installation's own quota → 422
        - publishPlanVersion: raising an installation's own quota publishes
        - publishPlanVersion: forceRegressive lets an own quota's cut through
- `packages/nest/tests/version-diff.test.js`
    - classifyPlanDiff — quotas
        - a version with no quotas at all → no quota changes
        - limit increase → IMPROVEMENT, nonRegressive=true
        - limit decrease → REGRESSION, nonRegressive=false
        - an installation's own quota lowered → REGRESSION
        - an installation's own quota raised → IMPROVEMENT
        - a quota the successor drops counts as 0 → REGRESSION
        - a quota the successor adds counts from 0 → IMPROVEMENT
        - unlimited replaced by a finite number → REGRESSION
        - a key that names something on Object.prototype is still read as a quota
        - and dropping one is a regression like any other
        - a value written as a string is read as the number it is
        - the same allowance written twice is not a change
        - "-1" is unlimited, and losing it is a regression
        - a value nothing can read is not evidence of an improvement
        - and it reaches the record as what it was, not as nothing
        - every change survives the round trip through a JSON column
        - a number too large to be one is a regression, not the best offer ever
        - a finite number replaced by unlimited → IMPROVEMENT

<!-- END proof -->

### SC-PLAN-011 — A published version says which day it applies from

🟢 Each successor starts strictly after the one before it, so for any given day there is exactly one
answer to "what was on offer".

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-bundle-version-has-a-window.integration.test.js`
    - two versions inside the same moment
        - the one whose window opened later wins
        - a version with no window at all loses to one that has a window it is inside
        - a closed window is excluded even when it is the later one
        - a superseded version without a last day does not come back when its successor closes
    - the edges of one window
        - a version is active throughout its last day, and not the next
        - a version is not active before its window opens
        - a bundle with no published version at all answers null, not an error
    - a version read back
        - carries the window it has stored
- `packages/core/tests/active-plan-version-query.test.js`
    - buildActivePlanVersionWhere
        - requires publishedAt IS NOT NULL
        - tolerates validFrom IS NULL ("valid since forever") alongside validFrom &lt;= asOf
        - validUntil day-inclusive: &gt;= startOfDay(asOf), not &gt; asOf
        - startOfUtcDay normalizes to 00:00 UTC
        - a superseded version only within a last day it carries
        - without withEndsAt: no endsAt clause (CatalogPlanVersion)
        - withEndsAt: adds an endsAt clause (PlanVersion)
    - isVersionActiveAt — the same window, for a row already read
        - validFrom is inclusive to the millisecond
        - validUntil is inclusive of its whole day
        - endsAt is exclusive: a version ended at the moment takes nothing
        - a superseded version takes bookings only within a last day it carries
        - an absent date does not close the window, and dates may come as strings
        - agrees with the WHERE clause on every combination around the boundaries
- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - PublicMarketingCatalogService — Plans (validFrom tolerance)
        - live plan version with validFrom=NULL appears in the catalog
        - findActivePlanVersion returns the NULL-validFrom version when it is the only live one
        - dated version wins over NULL-validFrom (fallback, not an override)
- `packages/nest/tests/validity-window.test.js`
    - the window a version is published with
        - the publish call wins over the draft for the start
        - the draft carries the start when the call does not
        - an explicit null end means unbounded, not "ask the draft"
        - a silent call still takes the draft’s end
- `packages/ui-vue/tests/newly-published-composables.test.js`
    - the barrels publish all four
        - every one of them arrived
    - attachCause
        - it attaches a cause without the ES2022 constructor option
        - it returns the same error rather than a copy
        - the property stays writable, the way the native one is
    - useMfaPrompt
        - a prompt opens the dialog and waits
        - a second prompt settles the first instead of stranding it
        - closing answers the caller with null
    - the plan wizard state
        - a provided state reaches a descendant
        - without a provider it hands back a fresh, unshared one
        - reset empties the draft
    - useSignOut
        - it ends the session and then goes to the login page
        - a rejecting logout still leaves the protected page
        - with no adapter it navigates anyway
        - the manifest cache is cleared whether or not an adapter ran

<!-- END proof -->

### SC-PLAN-012 — There is no gap and no overlap between two versions of a plan

🟢 Where a version states the last day it is valid, its successor starts the next day. A day on which
a plan exists but has no offer is refused rather than discovered by the first customer to land on
it.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plan-versions-service.test.js`
    - PlanVersionsService — published-but-future editing (Pack 2c)
        - the window of a version that is published and not on sale yet › is not moved ${what}, and
          nothing is stored
        - the window of a version that is published and not on sale yet › takes an end after its
          first day
        - the window of a version that is published and not on sale yet › is sent back as it stands
          with another price
        - the window of a version that is published and not on sale yet › that an earlier write left
          with a gap keeps neither a price nor the right day from being stored
        - the window of a version that is published and not on sale yet › that an earlier write left
          with a gap takes an end, and is not asked about its start
        - the window of a version that is published and not on sale yet › of a first version › moves
          to ${when}, since nothing ends the day before it
        - the window of a version that is published and not on sale yet › of a first version › does
          not move to ${when}: nobody confirmed that sale
        - the window of a version that is published and not on sale yet › of a draft is judged when
          it is published, not before
- `packages/nest/tests/validity-window.test.js`
    - the window a version is published with
        - the publish call wins over the draft for the start
        - the draft carries the start when the call does not
        - an explicit null end means unbounded, not "ask the draft"
        - a silent call still takes the draft’s end
- `packages/ui-vue/tests/plan-first-day.test.js`
    - the day a version of a plan may start on
        - of ${what}: ${only ??
    - what is wrong with the day a version is moved to
        - ${what}: ${problem ?? 'nothing'}
    - the day that is over is the UTC day, as the sale counts it
        - at ${now}, ${day} is ${problem ? 'on sale already' : 'to come'}
- `packages/ui-vue/tests/version-maps.test.js`
    - useLivePlanVersions
        - the endpoint and the plan list are both required
        - an empty plan list asks nothing
        - the live version is the newest published one that was not superseded
        - two versions activated on the same day are ordered by version number
        - a plan with no published version maps to null, not to a missing key
        - one failing plan does not blank the others
        - an unreadable body is treated as no versions
        - a changed plan list reloads on its own; an unchanged one does not
    - useBundleVersionsMap
        - the endpoint and the bundle list are both required
        - an empty bundle list asks nothing and holds an empty mapping
        - every bundle gets its list, keyed by id
        - a bundle whose versions fail gets an empty list, not a missing key
        - an unreadable body becomes an empty list
        - refreshOne() replaces one entry and leaves the rest as they were
        - a failing refreshOne() leaves the previous entry standing

<!-- END proof -->

### SC-PLAN-013 — A version is still valid on its own last day

🟢 Validity dates are inclusive, so an offer does not go dark on the day it is advertised until.

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - PublicMarketingCatalogService — Plans (validUntil day-inclusive)
        - single-day version (validFrom=validUntil=today) is active today
        - validUntil = yesterday → dark today
        - succession without a dead day: v1 (…–today) active today, v2 (tomorrow–) not yet

<!-- END proof -->

### SC-PLAN-014 — A plan that has ever been published is kept

🟢 It may be withdrawn from sale; it is not removed. Subscriptions reference the versions under it,
and the record has to survive them.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plans-service.test.js`
    - PlansService — root operations
        - softDeletePlan: live version → 422 PLAN_HAS_PUBLISHED_VERSIONS
        - softDeletePlan: superseded version (no live anymore) → 422 PLAN_HAS_PUBLISHED_VERSIONS

<!-- END proof -->

### SC-PLAN-015 — A plan with an open draft is not removed

🟢 The draft is published or discarded first, so no half-written offer disappears without anyone
deciding what it was for.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plans-service.test.js`
    - PlansService — root operations
        - createPlan + listPlans + getPlan happy path
        - createPlan: duplicate planKey → UnprocessableEntity
        - createPlan: a plan key is taken once for the installation
        - updatePlan changes label + sortOrder
        - updatePlan: NotFound for unknown ID
        - softDeletePlan without versions sets deletedAt + disappears from list
        - softDeletePlan idempotent (second call without throw)
        - softDeletePlan: NotFound for unknown ID
        - softDeletePlan: live version → 422 PLAN_HAS_PUBLISHED_VERSIONS
        - softDeletePlan: superseded version (no live anymore) → 422 PLAN_HAS_PUBLISHED_VERSIONS
        - softDeletePlan: only draft (nothing published) → allowed
        - hardDeletePlan: without versions → plan is gone from list
        - hardDeletePlan: with draft → 422 PLAN_HAS_DRAFTS
        - hardDeletePlan: with published version → 422 PLAN_HAS_PUBLISHED_VERSIONS
        - hardDeletePlan: NotFound for unknown ID
        - listPlans returns every plan of the installation
        - listPlans onlyPublished: only plans with a live version
        - listPlans onlyPublished: superseded version does not count as live

<!-- END proof -->

### SC-PLAN-016 — A version can be given an end date, and it lies in the future

🟢 Ending a version stops new bookings on it. It does not move anybody who is already on it.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/plan-versions-service.test.js`
    - PlanVersionsService — published-but-future editing (Pack 2c)
        - updatePlanDraft allows published-but-future version (latest, 0 subs)
        - updatePlanDraft blocks published-but-future version with subscription
        - updatePlanDraft blocks published version that is not latest-in-chain
        - the window of a version that is published and not on sale yet › is not moved ${what}, and
          nothing is stored
        - the window of a version that is published and not on sale yet › takes an end after its
          first day
        - the window of a version that is published and not on sale yet › is sent back as it stands
          with another price
        - the window of a version that is published and not on sale yet › that an earlier write left
          with a gap keeps neither a price nor the right day from being stored
        - the window of a version that is published and not on sale yet › that an earlier write left
          with a gap takes an end, and is not asked about its start
        - the window of a version that is published and not on sale yet › of a first version › moves
          to ${when}, since nothing ends the day before it
        - the window of a version that is published and not on sale yet › of a first version › does
          not move to ${when}: nobody confirmed that sale
        - the window of a version that is published and not on sale yet › of a draft is judged when
          it is published, not before
        - listPlanVersions annotates isLatestInChain + subscriptionCount on the latest version
        - updatePlanDraft fail-closed without SubscriptionRepository
- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - PublicMarketingCatalogService — Plans (validUntil day-inclusive)
        - single-day version (validFrom=validUntil=today) is active today
        - validUntil = yesterday → dark today
        - succession without a dead day: v1 (…–today) active today, v2 (tomorrow–) not yet
- `packages/nest/tests/validity-window.test.js`
    - the window a version is refused for
        - no start at all
        - a start that is not a date
        - a start with a time of day
        - but not the first moment of the day, as a stored draft gives it back
        - a start on or before the predecessor’s
        - a start that leaves a gap after a predecessor that ends
        - a predecessor without an end imposes no seam
        - an end that is not a date
        - an end with a time of day
        - an end on or before the start
        - the codes come from the caller, so a plan refuses as a plan
        - every refusal is worded by the catalogue, for a plan as for an add-on
        - the gapless refusal says which day it wanted

<!-- END proof -->

### SC-PLAN-017 — Publishing happens in the administration, never in a seed

🟢 Data loaded at set-up may create drafts. Turning a draft into an offer is an act an operator
performs and is recorded as having performed.

_Source:_ `docs/explanation/concepts.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-operator-runs-the-plan-catalogue.integration.test.js`
    - the plans an operator has on sale
        - a plan is found by its key, and a key nobody took is not
        - listing is ordered by sort order, then by key
        - a retired plan drops out of the list, and comes back when asked for
        - onlyPublished hides a plan whose versions are all still drafts
        - a plan key cannot be claimed twice, so no version lineage is shared
        - a retired plan still occupies its key
        - renaming a plan touches what was named and nothing else
        - renaming a plan that is gone says so instead of writing nothing
        - deleting a plan twice is not an error
    - the versions behind a plan
        - drafts are numbered in order, and listed that way
        - the current draft is the unpublished one, and there is none once it ships
        - the latest live version is the newest unsuperseded one
        - a terminated version is not live any more
        - a draft can be edited, and only the named fields move
        - a version published for a future date can still be corrected
        - editing a version that is gone says so
        - a draft can be discarded, a published version cannot, and a missing one is a no-op
        - publishing the same draft twice fails the second time
    - a tenant's own writes
        - a scheduled change is written, and only while the row is uncancelled
        - an immediate change binds the plan and refuses once a cancellation lands
        - a change that leaves the plan as it is › keeps the bound version when it moves only the
          rhythm
        - a change that leaves the plan as it is › a sale binds the version in effect
        - a change that leaves the plan as it is › a change to another plan is scheduled with the
          version it was quoted at, and bound to it
        - changing to a plan with no live version says so rather than binding nothing
        - an immediate change stays on its own connection
        - a second cancellation returns the first one instead of replacing it
        - an operator ending a contract on the spot flips the status
    - the statements a tenant write sends
        - an ordinary cancellation never names the status column
        - ending a contract on the spot does name it
        - an immediate change locks the row it decides from
    - the subscription a tenant is shown
        - a tenant with no subscription reads as none, not as an error
        - the dates and the plan version a person is shown all come back
        - the version a subscription is billed for cannot be deleted underneath it
        - the subscriptions on an earlier version of a plan are listed with their tenants
- `packages/nest/tests/plan-catalog-importer.test.js`
    - PlanCatalogImporterService
        - importFromYaml: first round → all created
        - importFromYaml: second run → all skipped (idempotent)
        - importFromYaml: plan without monthlyNet → warning + skip PlanVersion
- `packages/nest/tests/seed-gate-runner.test.js`
    - runSeedGateFromFile
        - report-only without snapshot → null + warning, no exit
        - blocking without snapshot → exit 4
        - report-only with violations → report, seed continues
        - blocking with violations → exit 4
        - clean seed → report ok, no exit
- `packages/nest/tests/seed-gate.test.js`
    - validateSeedAgainstSnapshot
        - all seeded features discovered → overall ok
        - plan with an undiscovered feature → PLAN_FEATURE_UNKNOWN + error
        - bundle with an undiscovered feature → BUNDLE_FEATURE_UNKNOWN
        - undiscovered quota → QUOTA_MISSING
        - empty input → ok
        - formatSeedGateReport shows entity + code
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

### SC-PLAN-018 — The version that applies is the one valid on the day of the purchase

🟢 💰 Not the newest one, and not the one the pricing page happened to be showing.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/prisma-plan-binding.test.js`
    - Prisma plan binding options
        - the omitted schema resolves to the defaults, binding the plan version on a change
        - normalized mode resolves both directions
        - a read finds a retired plan and finds nothing for a key no plan has
        - reading the versions of a plan no row has answers empty, in both repositories
    - normalized plan identity across Prisma adapters
        - catalog read uses the catalog delegate and exposes semantic planKey
        - catalog import resolves planKey to UUID and writes only the catalog delegate
        - entitlement and subscription adapters use their delegate and map UUID back
        - active subscription counts use authoritative PlanVersions
        - a subscription that has ended is not an active tenant
        - all subscription operations honor tenantSubscription.delegate, including tx reads
        - bundle booking count is opt-in and uses active cancellation semantics
        - findActive is day-inclusive and leaves out an ended version
        - active lookups prefer a dated version over a legacy NULL validFrom
    - PrismaPlanRepository normalized lifecycle
        - draft fields, active lookup, atomic publish, succession and termination round-trip
        - the default constructor keeps planKey storage and writes the dates
        - latest live lookup excludes a version whose explicit endsAt elapsed
        - legacy onlyPublished reads the live versions, and a key names one plan
        - legacy onlyPublished omits a plan whose only version is a draft
    - prismaPersistence schema forwarding
        - token factories receive normalized schema options
- `packages/core/tests/active-plan-version-query.test.js`
    - buildActivePlanVersionWhere
        - requires publishedAt IS NOT NULL
        - tolerates validFrom IS NULL ("valid since forever") alongside validFrom &lt;= asOf
        - validUntil day-inclusive: &gt;= startOfDay(asOf), not &gt; asOf
        - startOfUtcDay normalizes to 00:00 UTC
        - a superseded version only within a last day it carries
        - without withEndsAt: no endsAt clause (CatalogPlanVersion)
        - withEndsAt: adds an endsAt clause (PlanVersion)
    - isVersionActiveAt — the same window, for a row already read
        - validFrom is inclusive to the millisecond
        - validUntil is inclusive of its whole day
        - endsAt is exclusive: a version ended at the moment takes nothing
        - a superseded version takes bookings only within a last day it carries
        - an absent date does not close the window, and dates may come as strings
        - agrees with the WHERE clause on every combination around the boundaries
- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - PublicMarketingCatalogService — Plans (validFrom tolerance)
        - live plan version with validFrom=NULL appears in the catalog
        - findActivePlanVersion returns the NULL-validFrom version when it is the only live one
        - dated version wins over NULL-validFrom (fallback, not an override)
- `packages/ui-vue/tests/resolve-plans.test.js`
    - resolvePlans
        - picks the version on sale
        - falls back to the next scheduled version when nothing is on sale
        - gives a plan with only drafts a row without a version
        - marks a plan expired only when nothing is left to come
        - lists sub-rows without repeating the parent
        - sells a superseded predecessor until its successor starts
        - sells a version on the whole of its last day
        - does not sell a version superseded without a last day
        - does not sell a version that has ended, and hides a plan with nothing else
        - sorts by sortOrder, then by key
        - tells a plan whose versions were not read from one without versions
    - countPlans
        - counts what the tiles above the list show

<!-- END proof -->

### SC-PLAN-019 — Two operators cannot publish the same draft

🟢 The second one is told the draft has already been published rather than publishing it again.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-refused-write-names-what-it-found.test.js`
    - a catalogue version refused
        - a ${kind} published first is refused as moved, with its code and id
        - a ${kind} that is not there is refused as gone
- `packages/nest/tests/a-version-somebody-published-first-is-refused-by-code.test.js`
    - the operator who publishes second
        - is told the plan version is already published
        - is told the add-on version is already published
        - is told a version that went meanwhile is not found
        - an adapter failure that is no refusal still reaches the caller as it was
- `packages/nest/tests/version-publish.test.js`
    - assertOptimisticLockHeld
        - accepts exactly 1 update
        - 0 updates → OPTIMISTIC_LOCK_CONFLICT
        - multiple updates → OPTIMISTIC_LOCK_CONFLICT

<!-- END proof -->

### SC-PLAN-020 — A draft built on a version that has since been retired has to be rebased

🟢 Publishing it as it stands would put an offer live that was written against something no longer
current.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/version-publish.test.js`
    - assertBaseVersionFresh
        - accepts a non-superseded base
        - null base → BASE_NOT_FOUND
        - superseded base → BASE_SUPERSEDED

<!-- END proof -->

### SC-PLAN-021 — A plan that is not sold self-service says so and says who to ask

🟢 A tenant meeting a negotiated plan is pointed at the provider rather than at a button that will not
work. A plan may also be one that cannot be left by self-service, which is the same idea in the
other direction.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/onboarding-subscription.test.js`
    - onboarding throws ForbiddenException for blocked self-service plans

<!-- END proof -->

### SC-PLAN-022 — Everything wrong with an uploaded catalogue is reported at once

🟢 An operator fixing a plan file sees every error in one pass rather than discovering them one round
trip at a time.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-operator-runs-the-plan-catalogue.integration.test.js`
    - the plans an operator has on sale
        - a plan is found by its key, and a key nobody took is not
        - listing is ordered by sort order, then by key
        - a retired plan drops out of the list, and comes back when asked for
        - onlyPublished hides a plan whose versions are all still drafts
        - a plan key cannot be claimed twice, so no version lineage is shared
        - a retired plan still occupies its key
        - renaming a plan touches what was named and nothing else
        - renaming a plan that is gone says so instead of writing nothing
        - deleting a plan twice is not an error
    - the versions behind a plan
        - drafts are numbered in order, and listed that way
        - the current draft is the unpublished one, and there is none once it ships
        - the latest live version is the newest unsuperseded one
        - a terminated version is not live any more
        - a draft can be edited, and only the named fields move
        - a version published for a future date can still be corrected
        - editing a version that is gone says so
        - a draft can be discarded, a published version cannot, and a missing one is a no-op
        - publishing the same draft twice fails the second time
    - a tenant's own writes
        - a scheduled change is written, and only while the row is uncancelled
        - an immediate change binds the plan and refuses once a cancellation lands
        - a change that leaves the plan as it is › keeps the bound version when it moves only the
          rhythm
        - a change that leaves the plan as it is › a sale binds the version in effect
        - a change that leaves the plan as it is › a change to another plan is scheduled with the
          version it was quoted at, and bound to it
        - changing to a plan with no live version says so rather than binding nothing
        - an immediate change stays on its own connection
        - a second cancellation returns the first one instead of replacing it
        - an operator ending a contract on the spot flips the status
    - the statements a tenant write sends
        - an ordinary cancellation never names the status column
        - ending a contract on the spot does name it
        - an immediate change locks the row it decides from
    - the subscription a tenant is shown
        - a tenant with no subscription reads as none, not as an error
        - the dates and the plan version a person is shown all come back
        - the version a subscription is billed for cannot be deleted underneath it
        - the subscriptions on an earlier version of a plan are listed with their tenants
- `packages/cli/tests/generated-catalog-loads.test.js`
    - the catalogue init writes is one the platform accepts
        - with a single quota
        - with several, including a camel-cased key
        - and with --skip-hasher, which does not touch the catalogue
        - the check is not vacuous — a hand-broken catalogue is refused
    - either init refuses the input, or the platform accepts the output
        - JSON.stringify(input)
- `packages/nest/tests/plan-catalog-importer.test.js`
    - PlanCatalogImporterService
        - importFromYaml: first round → all created
        - importFromYaml: second run → all skipped (idempotent)
        - importFromYaml: plan without monthlyNet → warning + skip PlanVersion
- `packages/nest/tests/plan-catalog-loader.test.js`
    - loadPlanCatalogFromString accepts valid example
    - loadPlanCatalogFromString rejects schemaVersion != 1
    - loadPlanCatalogFromString rejects missing required fields
    - loadPlanCatalogFromString rejects addons block (#49 — no addon sales)
    - cross-field: plan references unknown featureKey → error
    - cross-field: duplicate plan IDs → error
    - cross-field: plannedOnly:true allows plan reference (roadmap marker)
    - crossFieldChecks: false skips consistency checks
    - loadPlanCatalogFromFile reads YAML file from disk
    - loadPlanCatalogFromFile throws for non-existent file
    - PlanCatalogValidationError contains error list
    - a catalogue without tenantBilling is refused, and the field is named
    - a rhythm nobody named is refused, rather than read as zero
    - a self-service list nobody named is refused too
    - lead times nobody named are refused, and the field is named
    - a list of lead times that promises no reminder, or one twice, is refused
    - lead times in any order, the period shorter than some, are read as written
    - empty lists and zeroes are values, not omissions
    - a negative notice period is refused
    - a fractional notice period is refused — days are whole
    - an unknown member of the block is refused, not ignored
    - a VAT rate is a percentage: a fraction is refused, and the bounds are percentages
    - the issuer names an entity, or the file does not load

<!-- END proof -->

### SC-PLAN-023 — A catalogue that cannot be read is the caller's mistake, not a server failure

🟢 It is answered as a rejected upload rather than as an internal error. A caller cannot otherwise
tell a bad file from a broken server, and the one they can fix is the one that looked unfixable.

_Source:_ `docs/reference/error-codes.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/generated-catalog-loads.test.js`
    - the catalogue init writes is one the platform accepts
        - with a single quota
        - with several, including a camel-cased key
        - and with --skip-hasher, which does not touch the catalogue
        - the check is not vacuous — a hand-broken catalogue is refused
    - either init refuses the input, or the platform accepts the output
        - JSON.stringify(input)
- `packages/nest/tests/plan-catalog-loader.test.js`
    - loadPlanCatalogFromString accepts valid example
    - loadPlanCatalogFromString rejects schemaVersion != 1
    - loadPlanCatalogFromString rejects missing required fields
    - loadPlanCatalogFromString rejects addons block (#49 — no addon sales)
    - cross-field: plan references unknown featureKey → error
    - cross-field: duplicate plan IDs → error
    - cross-field: plannedOnly:true allows plan reference (roadmap marker)
    - crossFieldChecks: false skips consistency checks
    - loadPlanCatalogFromFile reads YAML file from disk
    - loadPlanCatalogFromFile throws for non-existent file
    - PlanCatalogValidationError contains error list
    - a catalogue without tenantBilling is refused, and the field is named
    - a rhythm nobody named is refused, rather than read as zero
    - a self-service list nobody named is refused too
    - lead times nobody named are refused, and the field is named
    - a list of lead times that promises no reminder, or one twice, is refused
    - lead times in any order, the period shorter than some, are read as written
    - empty lists and zeroes are values, not omissions
    - a negative notice period is refused
    - a fractional notice period is refused — days are whole
    - an unknown member of the block is refused, not ignored
    - a VAT rate is a percentage: a fraction is refused, and the bounds are percentages
    - the issuer names an entity, or the file does not load

<!-- END proof -->

### SC-PLAN-024 — The order plans appear in is set by moving them, not by typing numbers

🟢 An operator drags a row, or moves it with the keyboard, and the platform works out the priorities.
Gaps an operator deliberately left are preserved, and a plan with no live version has no handle to
grab, because there is nothing to order.

_Source:_ release 1.0.0-rc.4

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/public-marketing-catalog-bundles.test.js`
    - PublicMarketingCatalogService — comparison matrix (staircase sorting)
        - feature rows: widest coverage first, on a tie the leading plan column
- `packages/ui-vue/tests/reorder-priorities.test.js`
    - reorderedPriorities
        - a move within equal priorities produces the order it promises
        - it keeps the gaps an operator chose
        - rows that keep their value are reported as unchanged
        - no move, no writes
        - a value at the top of the range stays inside it
        - a list already at the ceiling still separates
        - pulling ties apart never goes below zero
        - a move to the end lands at the end
- `packages/ui-vue/tests/resources-plans.test.js`
    - bindResource
        - supplies http and context, leaving the operation its own arguments
        - binds every operation the resource declares, and nothing else
        - reads a context getter per call, so a changed endpoint is picked up
    - plansResource
        - list addresses the plan catalogue
        - list turns an empty response into an empty list, not null
        - tenantCounts has its own path and the same scoping
        - tenantCounts turns an empty response into an empty map
        - create posts to the unscoped collection — the body carries the project
        - update patches the plan by id
        - softDelete and hardDelete are different endpoints
        - a delete tolerates both an empty response and one with a body
    - planVersionsResource
        - reading versions goes through the plan
        - creating a draft goes through the plan too
        - but every mutation of an existing version addresses the version directly
        - discarding a draft deletes the version, not the plan
        - listForPlan turns an empty response into an empty list
    - the shared request policy
        - sends a JSON content type
        - a caller header wins over the default
        - serialises the body — the transport only carries strings
        - sends no body when there is none, rather than the string "undefined"
        - a client that resolved with no status never reads as an answer
        - a 204 and an unparsable 2xx both read as no body
        - a non-2xx throws an AdminError carrying the parsed body and the code
        - what the server said survives — a page must not lose actionable text
        - a validation array is joined here too, not only in the JSON helper
        - a non-2xx without a readable body still reports its status
        - a mutation that answers with nothing is a failure, not a null
        - each empty-body failure names the operation it came from
        - publish with no options sends an empty payload, not nothing
        - a request with no init at all defaults to GET
        - requestJsonBody names the default method when it has no init either
        - a non-string code on the body is not treated as a code
        - a non-2xx whose body is not an object still carries what came back
        - requestJsonBody passes a present body through untouched
- `packages/ui-vue/tests/use-plans.test.js`
    - usePlans — construction
        - refuses to run without an endpoint, because the platform cannot guess it
        - does not load until asked
        - autoLoad fires exactly one request
    - usePlans — load
        - fills the list and clears loading
        - an empty response is an empty list, not a failure
        - a failure lands in error and does not escape
        - tenantCounts failing is swallowed on purpose and leaves an empty map
    - usePlans — mutations keep the list in step
        - create appends what came back
        - update replaces in place, keeping the order
        - softDelete removes the row
        - a rejected delete leaves the row where it was
        - a create that answers with nothing is a failure, not a silent no-op
    - usePlanVersions
        - needs both an endpoint and a plan
        - load fills the versions
        - createDraft appends the nested version, not the whole result
        - publish replaces the version in place
        - discardDraft removes it
        - terminateVersion replaces the version with what came back
        - its errors carry the API name they came from

<!-- END proof -->

### SC-PLAN-026 — A version is sold from the moment it is published, not from the next start

🟢 💰 A plan the operator publishes while the application runs is priced, checked and recorded at
once: a promo code for it, a plan change and the contract it freezes, the public catalogue and the
plan editor read the plans as they stand when they are asked, not as they stood when the process
started. The same holds for a changed price and a retired plan. Otherwise a new plan cannot be sold
with a code until the next deploy, and a contract names the new version while recording the old
one's price.

The one answer allowed to lag is a tenant's entitlements, which are cached for at most a minute: a
feature marked as planned only stops being granted within that minute rather than at once. Nothing
that is priced or recorded is taken from that cache: a contract records the version its subscription
is bound to — the one a plan change bound, or the one a tenant has kept while a successor went on
sale (`SC-SUB-024`) — and computes its entitlements fresh.

_Source:_ #289

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-plan-published-after-boot-is-read-at-once.test.js`
    - the plans a running application reads
        - a plan published after the start is there on the next read
        - a price changed after the start is the price read
        - a plan retired after the start is gone from the next read
        - each read asks for the versions on sale at the moment it is made
        - a sink that cannot read stops the start, rather than the first customer
    - the two halves of the catalogue
        - the settings carry no plans and no features, so nobody reads the start-time ones
        - a catalogue given at start answers both, with the settings split off
        - the key that used to carry both is not provided, so a consumer on it fails at start
    - what reads the plans on behalf of somebody
        - the manifest the plan editor reads lists a plan published after the start
        - a tenant on a plan published after the start gets its features
    - the order the plans are read in
        - is the same on every read, whatever order the database returns a tie in
- `packages/nest/tests/entitlement-service.test.js`
    - EntitlementService — a feature marked planned only after the service was built
        - is granted at most a minute longer, the time a cached answer may be old
        - a caller that read the catalogue gets the answer computed from that reading
        - a reading handed in does not become the answer for everybody else
- `packages/nest/tests/plan-change-preview.test.js`
    - a plan the operator publishes after the service was built
        - is found, ranked and priced by the plans as they stand now
        - a changed price is the one the proration charges
        - a retired plan is refused as not in the catalogue
- `packages/nest/tests/promo-service.test.js`
    - a plan the operator publishes after the service was built
        - takes a code at once, priced at what was published
        - a changed price decides the minimum amount, not the price the service started with
        - an absolute code is held against the lowest price as it stands
        - a retired plan takes no code any more
        - redeeming checks against the published plans too
        - a code refused before any price matters costs no read of the plans
        - one preview reads the plans once, so its checks and its price see the same ones
- `packages/nest/tests/public-catalog-controller.test.js`
    - a plan published after the controller was built is listed at once, and a retired one is gone
- `packages/nest/tests/subscription-contract-freeze-service.test.js`
    - a plan the operator publishes after the service was built
        - is recorded under the name it is sold under, at the price it was bound at
        - its entitlement snapshot is filtered against the same reading

<!-- END proof -->

### SC-PLAN-027 — The catalogue, every price and every booking name the same version at the same moment

🔵 _(Superseded on 2026-12-01 by `SC-PLAN-030`.)_ 💰 Which version of a plan is on sale is decided
once, by its dates: published, begun, not past its last day, not ended, and — once superseded — only
within a last day it carries, so a version that has been replaced never comes back on sale when its
successor ends. The tenant's plan list, the plan-change preview, the public catalogue, checkout, the
add-on preview, a booking and the offer to existing subscribers all ask that one question, so the
version a customer is shown is the one they are bound to. A version published today that starts next
month goes on sale on that day — without a restart, like everything published while the application
runs (`SC-PLAN-026`) — and until then its predecessor stays on sale. The dates always apply: no
setting leaves them out.

_Source:_ #357

### SC-PLAN-028 — The admin says whether a version is on sale by the rule a booking follows

🟢 Every admin screen that shows where a plan or add-on version stands says it by the rule the
platform sells by (`SC-PLAN-030`, `SC-BUN-035`): a draft, on sale from a day, on sale — until its
last day where one is known — or off sale since a day. A predecessor whose successor starts next
month reads as on sale until then, not as superseded, and the plan list, the plan detail, the
matrix, the marketing page and the add-on pages give the same answer for the same version at the
same moment, with the day in the reader's language.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/version-sale.test.js`
    - the sale state of a version
        - is on sale until its last day, though a successor has superseded it
        - stays on sale for the whole of its last day
        - is off sale from the day after its last day
        - is on sale from its first day before it starts
        - is off sale, with no day, when it was superseded without a last day
        - is not announced when it was superseded before it ever started
        - ends at its end moment, and is on sale until the day before a midnight end
        - reads an end at the close of a day as that day sold in full
        - takes the earlier of a last day and an end
        - is a draft until it is published
    - the version on sale among several
        - is the superseded predecessor until its successor starts, then the successor
        - prefers the latest start, a version without one last, then the highest number
        - is nobody when nothing is on sale
        - is, for a listing, the next one scheduled where nothing is on sale yet
- `packages/ui-vue/tests/available-bundle.test.js`
    - an add-on offered beside the plans
        - is offered at its version on sale, on the plans that version allows
        - is offered at its next version where none is on sale yet
        - is not offered once its last version has ended
        - is not offered with only a draft
        - keeps an empty list of plans meaning every plan where the version says so
- `packages/ui-vue/tests/component/a-bundle-version-is-on-sale-by-its-dates.test.ts`
    - a bundle version in the admin
        - is on sale, though a successor has superseded it
        - stays on sale for the whole of its last day
        - is off sale once its successor has started
        - is off sale when it was superseded without a last day
        - is not scheduled when it was superseded before it ever started
        - is a draft until it is published
        - names the bundle by the version that decides its state
- `packages/ui-vue/tests/version-sale.test.js`
    - the state the admin reads
        - is the platform's, handed on
    - the words for it
        - names the day where the state has one
        - says it without a day where there is none
        - writes a day picked and stored at its UTC midnight as that day, so it does not slip back

<!-- END proof -->

### SC-PLAN-029 — A version subscriptions still move onto cannot end before they have

🟢 💰 Ending a plan version is refused while subscriptions told of a retirement still have to move
onto it — still on the retired version, and not ended by their date. While one of them is past its
date, a move the platform could not make yet, it cannot end at all, and the refusal says how many;
otherwise it may end from the day after the last of their dates, which leaves the run that moves
them a day to catch up, and the refusal names that day.

_Source:_ #357

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-retirement-is-offered-where-it-is-wired.test.js`
    - where retiring is wired, it also takes effect
        - the catalogue asks tenant billing before it ends a version, and nothing without it
- `packages/nest/tests/a-retirement-takes-effect.test.js`
    - ending a version subscriptions still move onto
        - is refused before the day after the last of their dates, and allowed from it
        - is allowed where nobody is left to move: moved already, or ended by their date
        - is refused while a notice onto it has reached nobody, whatever end is asked for
        - is refused while a move is past its date and not made, whatever end is asked for
        - is allowed for a version no retirement names
        - is asked by the catalogue before it ends a version, which writes nothing when refused

<!-- END proof -->

### SC-PLAN-030 — The catalogue, every price and every plan booking name the same version at once

🟢 💰 Which version of a plan is on sale is decided once, by its dates: published, begun, not past its
last day, not ended, and — once superseded — only within a last day it carries, so a version that
has been replaced never comes back on sale when its successor ends. The tenant's plan list, the
plan-change preview, the public catalogue, checkout, a booking and the offer to existing subscribers
all ask that one question, so the version a customer is shown is the one they are bound to. A
version published today that starts next month goes on sale on that day — without a restart, like
everything published while the application runs (`SC-PLAN-026`) — and until then its predecessor
stays on sale. The dates always apply: no setting leaves them out. An add-on is not measured against
the version on sale: what it would add is read against the version the subscription is bound to
(`SC-SUB-024`), because that is what the tenant has.

_Source:_ #539

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/active-plan-version-query.test.js`
    - buildActivePlanVersionWhere
        - a superseded version only within a last day it carries
    - isVersionActiveAt — the same window, for a row already read
        - a superseded version takes bookings only within a last day it carries
- `packages/nest/tests/a-bundle-preview-reads-the-version-the-subscription-is-bound-to.test.js`
    - what an add-on would add to the plan
        - is read against the version bound where it holds the add-on and the version on sale does
          not
        - is read against the version bound where the version on sale holds the add-on and it does
          not
        - is read against the version bound when a cancellation is undone
        - names what the version bound holds of it where that is part
- `packages/nest/tests/a-newer-version-is-offered.test.js`
    - the version offered is the one a booking made now would bind
        - by its validity window, not the newest published
- `packages/nest/tests/a-plan-published-after-boot-is-read-at-once.test.js`
    - the plans a running application reads
        - each read asks for the versions on sale at the moment it is made
- `packages/nest/tests/an-offer-is-priced-from-the-catalogue.test.js`
    - the plan version checkout prices
        - is the one on sale at the moment the offer is priced
        - a repository that cannot say which version is on sale stops the start
- `packages/nest/tests/entitlement-service.test.js`
    - EntitlementService — deriveLimits + Resolution
        - TRIAL: the plan the trial grants is read at its version on sale at that moment
- `packages/nest/tests/plan-change-preview.test.js`
    - a subscriber on an older version of the plan
        - is quoted a change at a version the change can name › another plan at the version on sale
          now, priced from that version and named by it

<!-- END proof -->

### SC-PLAN-031 — A plan's page says what happened to it and to its versions

🟢 The audit log below a plan lists the entries of that plan and of its versions, newest first and
none of another plan: which version was published, taken off sale or retired, when, and by whom. What
the platform writes itself is named in words; an entry an application adds keeps the name the
application gave it. Where it stops: the page reads the newest 200 entries about plans and the newest
200 about their versions, so an older one may be found only on the page of the audit log.

_Source:_ #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/ui-vue/tests/component/the-plans-page-says-what-is-true.test.ts`
    - the audit log of a plan
        - holds what happened to its versions, in words
        - names who %s is
        - names the year of what happened, in %s
        - that cannot be read says so, instead of leaving the page without it
- `packages/ui-vue/tests/the-audit-log-of-one-plan.test.js`
    - the audit log of one plan
        - holds the plan and its versions, the newest first
        - of a plan that was left meanwhile is not shown at the next one
        - that cannot be read is said to be that, not to be empty

<!-- END proof -->

### SC-PLAN-033 — An imported version takes the place of the one on sale whole, or not at all

🟢 An import that fails part way leaves the version on sale as it was. The next import writes what is
missing and leaves what is there.

_Source:_ #584

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/an-imported-version-is-written-whole.integration.test.js`
    - an import supersedes the version on sale and writes the next, or does neither
- `packages/adapter-prisma/tests/integration/an-import-and-a-promotion-are-written-whole.integration.test.js`
    - the import of a plan version
        - supersedes the version on sale and writes the next, or does neither

<!-- END proof -->

### SC-PLAN-032 — A version that only renames a feature is published without a confirmation

🟢 Where the code says that one feature replaces another, two versions of a plan or of an add-on are
compared by the names features go by today. A version that writes the feature with its new key takes
nothing away and adds nothing, so publishing it asks for no confirmation; the comparison names the
rename on a line of its own, with both keys. The server and the administration judge the same two
versions alike.

Where it stops: a feature split into several is renamed only as far as the version names its parts,
and one left out is missing. A successor without code yet replaces nothing, so the old key is missed;
the platform goes by the entries of the catalogue and by the plan catalogue the grants are read from,
and one of them saying so is enough. Whatever else the version takes away or makes dearer is
confirmed as before, and named without the rename. Where the platform is given no snapshot of the
code, it compares the keys as written, and so does a page that cannot read what the catalogue says
of features. Features that replace each other in a circle have no name of today: publishing a further
version is refused with the circle named, whatever is confirmed.

_Source:_ `docs/guides/change-the-feature-vocabulary.md` · #339

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-rename-is-neither-a-loss-nor-a-gain.test.js`
    - what a newer version is said to change
        - of ${kind}: ${version.what}
        - without the names, the keys are compared as they were written
        - a new key that ${what} mark as planned only replaces nothing
        - where nothing is known of the code, a feature goes by the name it was written with
- `packages/nest/tests/a-rename-is-published-without-a-confirmation.test.js`
    - publishing a version of ${kind} that names features by other keys
        - ${version.what}: ${version.asks ? 'refused until confirmed' : 'published, and written
          down'}
        - without a snapshot of the code the keys are compared as written
        - the plan catalogue ${what} says that the new key has no code yet: refused
        - where nothing says that the new key has no code, it is a rename
        - features that replace each other in a circle are refused with the circle
    - an application wired without catalogue entries reads the plan catalogue it grants by
- `packages/ui-vue/tests/component/a-rename-needs-no-confirmation.test.ts`
    - the dialog that publishes an add-on
        - ${version.what}: ${version.asks ? 'asks to confirm, as the server does' : 'asks for
          nothing'}
        - says a rename as such, with both keys: %s
        - names a feature the catalogue has no word for by its key alone
        - asks where only the plan catalogue says that the new key has no code yet
        - where the server finds more than the page › a new key was marked as not built yet: it
          shows the loss and asks
        - where the server finds more than the page › the draft was made dearer: the facts name the
          price the change names
        - where the server finds more than the page › a draft that cannot be read again still shows
          what the server found
        - where the server finds more than the page › opened again, it judges for itself again
    - a plan version that renames a feature
        - is published without a tick
        - reads so on the plan’s page: one line, neither added nor removed
        - reads so in the comparison of the editor
        - takes the old one away in both while the new one is not built yet
- `packages/ui-vue/tests/what-a-version-changes-is-read-back.test.js`
    - what a refused publish found
        - is every change it names
        - is nothing in ${what}
    - the features of a rename
        - are read ${what}

<!-- END proof -->
